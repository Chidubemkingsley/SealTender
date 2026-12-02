// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice QoreChain post-quantum precompiles active on testnet (qorechain-diana, EVM 9800).
interface IQorePQC {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external view returns (bool);
    function pqcKeyStatus(address account)
        external view returns (bool registered, bytes32 keyHash, uint8 algorithmId, bool possessionProven);
}
