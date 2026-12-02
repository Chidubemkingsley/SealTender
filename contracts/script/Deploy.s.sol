// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {SealedTender} from "../src/SealedTender.sol";

contract Deploy is Script {
    function run() external returns (SealedTender sealedTender) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(pk);
        sealedTender = new SealedTender();
        vm.stopBroadcast();
        console.log("SealedTender deployed at", address(sealedTender));
    }
}
