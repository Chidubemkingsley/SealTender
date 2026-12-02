// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IQorePQC} from "./interfaces/IQorePQC.sol";

/// @title SealTender
/// @notice Sealed supplier quotes for a private company's request for quotation.
contract SealedTender {
    address internal constant PQC_VERIFY = address(0x0000000000000000000000000000000000000a01);

    struct Request {
        address creator;
        string title;
        bytes32 specHash;
        uint64 deadline;
        uint32 quoteCount;
        uint32 openedCount;
        bool awarded;
        uint32 winner;
        string[] recipients;
    }

    struct Quote {
        address bidder;
        string bidderLabel;
        bytes32 commitment;
        bytes envelope;
        bytes pqPublicKey;
        uint256 price;
        bytes32 plaintextHash;
        bool opened;
    }

    struct QuoteInput {
        bytes envelope;
        bytes32 commitment;
        string bidderLabel;
        bytes pqPublicKey;
        bytes pqSignature;
    }

    mapping(uint256 => Request) internal requests;
    mapping(uint256 => Quote[]) internal quotes;
    uint256 public requestCount;

    event RequestCreated(uint256 indexed id, address indexed creator, string title, uint64 deadline);
    event QuoteSubmitted(uint256 indexed id, uint32 indexed index, address indexed bidder, bytes32 commitment);
    event QuoteOpened(uint256 indexed id, uint32 indexed index, uint256 price, bytes32 plaintextHash);
    event Awarded(uint256 indexed id, uint32 indexed index, uint256 price);

    function createRequest(string calldata title, bytes32 specHash, uint64 deadline, string[] calldata recipients)
        external returns (uint256 id)
    {
        require(bytes(title).length > 0 && bytes(title).length <= 160, "title");
        require(deadline > block.timestamp, "deadline in the past");
        require(recipients.length > 0 && recipients.length <= 4, "1-4 recipients");
        id = ++requestCount;
        Request storage r = requests[id];
        r.creator = msg.sender;
        r.title = title;
        r.specHash = specHash;
        r.deadline = deadline;
        for (uint256 i = 0; i < recipients.length; i++) r.recipients.push(recipients[i]);
        emit RequestCreated(id, msg.sender, title, deadline);
    }

    function submitQuote(uint256 id, QuoteInput calldata q) external returns (uint32 index) {
        Request storage r = requests[id];
        require(r.creator != address(0), "no such request");
        require(block.timestamp < r.deadline, "request closed");
        require(q.envelope.length > 0, "empty envelope");
        require(q.commitment != bytes32(0), "empty commitment");
        require(keccak256(q.envelope) == q.commitment, "commitment does not match envelope");
        require(q.pqPublicKey.length > 0 && q.pqSignature.length > 0, "missing post-quantum signature");
        bytes memory message = commitmentMessage(id, q.commitment, msg.sender);
        require(IQorePQC(PQC_VERIFY).pqcVerify(q.pqPublicKey, q.pqSignature, message), "invalid post-quantum signature");
        index = r.quoteCount;
        quotes[id].push(Quote(msg.sender, q.bidderLabel, q.commitment, q.envelope, q.pqPublicKey, 0, bytes32(0), false));
        r.quoteCount = index + 1;
        emit QuoteSubmitted(id, index, msg.sender, q.commitment);
    }

    function openQuote(uint256 id, uint32 index, uint256 price, bytes32 plaintextHash) external {
        Request storage r = requests[id];
        require(msg.sender == r.creator, "creator only");
        require(block.timestamp >= r.deadline, "deadline not reached");
        require(!r.awarded, "already awarded");
        require(index < r.quoteCount, "no such quote");
        require(plaintextHash != bytes32(0), "empty plaintext hash");
        Quote storage q = quotes[id][index];
        require(!q.opened, "already opened");
        q.opened = true;
        q.price = price;
        q.plaintextHash = plaintextHash;
        r.openedCount += 1;
        emit QuoteOpened(id, index, price, plaintextHash);
    }

    function awardLowest(uint256 id, uint32 index) external {
        Request storage r = requests[id];
        require(msg.sender == r.creator, "creator only");
        require(block.timestamp >= r.deadline, "deadline not reached");
        require(!r.awarded, "already awarded");
        require(index < r.quoteCount, "no such quote");
        Quote storage chosen = quotes[id][index];
        require(chosen.opened, "quote not opened");
        uint256 best = chosen.price;
        for (uint32 i = 0; i < r.quoteCount; i++) {
            Quote storage q = quotes[id][i];
            if (q.opened) require(q.price >= best, "not the cheapest opened quote");
        }
        r.awarded = true;
        r.winner = index;
        emit Awarded(id, index, best);
    }

    /// @notice Exact bytes a supplier signs; includes the submitting address.
    function commitmentMessage(uint256 id, bytes32 commitment, address bidder) public view returns (bytes memory) {
        return abi.encode(address(this), block.chainid, id, commitment, bidder);
    }

    function getRequest(uint256 id) external view returns (Request memory) { return requests[id]; }

    function getQuote(uint256 id, uint32 index)
        external view
        returns (address bidder, string memory bidderLabel, bytes32 commitment, uint256 envelopeLength,
                 uint256 price, bytes32 plaintextHash, bool opened)
    {
        Quote storage q = quotes[id][index];
        return (q.bidder, q.bidderLabel, q.commitment, q.envelope.length, q.price, q.plaintextHash, q.opened);
    }

    function getEnvelope(uint256 id, uint32 index) external view returns (bytes memory) { return quotes[id][index].envelope; }
    function getPqPublicKey(uint256 id, uint32 index) external view returns (bytes memory) { return quotes[id][index].pqPublicKey; }
}
