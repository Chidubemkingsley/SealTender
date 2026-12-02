// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SealedTender} from "../src/SealedTender.sol";
import {IQorePQC} from "../src/interfaces/IQorePQC.sol";

contract SealedTenderTest is Test {
    SealedTender internal tender;
    address internal constant PQC_VERIFY = address(0x0000000000000000000000000000000000000a01);
    address internal buyer = address(0xB0B);
    address internal supplier = address(0x5EED);
    uint256 internal id;
    uint64 internal deadline;
    bytes internal envelope = hex"0102030405060708";
    bytes32 internal commitment;
    bytes internal pqPubKey = new bytes(2592);
    bytes internal pqSig = new bytes(4627);

    function setUp() public {
        tender = new SealedTender();
        commitment = keccak256(envelope);
        vm.warp(1_700_000_000);
        vm.mockCall(PQC_VERIFY, abi.encodeWithSelector(IQorePQC.pqcVerify.selector), abi.encode(true));
        deadline = uint64(block.timestamp + 3 days);
        string[] memory recipients = new string[](1);
        recipients[0] = "qor1buyer";
        vm.prank(buyer);
        id = tender.createRequest("Steel supply", keccak256("spec"), deadline, recipients);
    }

    function _quote() internal view returns (SealedTender.QuoteInput memory) {
        return SealedTender.QuoteInput(envelope, commitment, "qor1supplier", pqPubKey, pqSig);
    }

    function testCreateRequest() public view {
        SealedTender.Request memory r = tender.getRequest(id);
        assertEq(r.creator, buyer);
        assertEq(r.recipients[0], "qor1buyer");
    }

    function testSubmitStoresCiphertext() public {
        vm.prank(supplier);
        assertEq(tender.submitQuote(id, _quote()), 0);
        assertEq(keccak256(tender.getEnvelope(id, 0)), commitment);
    }

    function testSubmitRejectsTamperedEnvelope() public {
        SealedTender.QuoteInput memory q = _quote();
        q.envelope = hex"deadbeef";
        vm.prank(supplier);
        vm.expectRevert(bytes("commitment does not match envelope"));
        tender.submitQuote(id, q);
    }

    function testSubmitRejectsBadSignature() public {
        vm.mockCall(PQC_VERIFY, abi.encodeWithSelector(IQorePQC.pqcVerify.selector), abi.encode(false));
        vm.prank(supplier);
        vm.expectRevert(bytes("invalid post-quantum signature"));
        tender.submitQuote(id, _quote());
    }

    function testSubmitRejectsAfterDeadline() public {
        vm.warp(deadline);
        vm.prank(supplier);
        vm.expectRevert(bytes("request closed"));
        tender.submitQuote(id, _quote());
    }

    function testOpenRejectedBeforeDeadline() public {
        vm.prank(supplier);
        tender.submitQuote(id, _quote());
        vm.prank(buyer);
        vm.expectRevert(bytes("deadline not reached"));
        tender.openQuote(id, 0, 18_450_000, keccak256("p"));
    }

    function testOpenOnlyCreator() public {
        vm.prank(supplier);
        tender.submitQuote(id, _quote());
        vm.warp(deadline);
        vm.prank(supplier);
        vm.expectRevert(bytes("creator only"));
        tender.openQuote(id, 0, 18_450_000, keccak256("p"));
    }

    function testAwardPicksCheapest() public {
        vm.prank(supplier);
        tender.submitQuote(id, _quote());
        bytes memory second = hex"0a0b0c";
        vm.prank(address(0xA11CE));
        tender.submitQuote(id, SealedTender.QuoteInput(second, keccak256(second), "qor1other", pqPubKey, pqSig));
        vm.warp(deadline);
        vm.startPrank(buyer);
        tender.openQuote(id, 0, 18_450_000, keccak256("p0"));
        tender.openQuote(id, 1, 17_900_000, keccak256("p1"));
        vm.expectRevert(bytes("not the cheapest opened quote"));
        tender.awardLowest(id, 0);
        tender.awardLowest(id, 1);
        assertEq(tender.getRequest(id).winner, 1);
        vm.stopPrank();
    }

    function testMessageBindsBidder() public view {
        assertTrue(keccak256(tender.commitmentMessage(id, commitment, supplier))
            != keccak256(tender.commitmentMessage(id, commitment, address(0xA11CE))));
    }
}
