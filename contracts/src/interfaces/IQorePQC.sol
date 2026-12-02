// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice QoreChain post-quantum precompiles active on testnet (qorechain-diana, EVM 9800).
/// @dev Addresses are documented on QoreChain's builder FAQ: `pqcVerify` is `0x…0a01`,
///      `pqcKeyStatus` is `0x…0a02`. Both are read-only precompiles and are not callable
///      through `eth_call` state overrides on the current testnet.
interface IQorePQC {
    /// @notice Verify an ML-DSA signature. Precompile `0x0000000000000000000000000000000000000a01`.
    /// @param pubkey ML-DSA public key (2592 bytes for ML-DSA-87).
    /// @param signature ML-DSA signature (4627 bytes for ML-DSA-87).
    /// @param message Exact bytes that were signed.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external view returns (bool valid);

    /// @notice Read the ML-DSA key registered to an account.
    ///         Precompile `0x0000000000000000000000000000000000000a02`.
    /// @param account EVM (`0x…`) or native-mapped account address.
    /// @return registered Whether the account has a registered PQC key.
    /// @return algorithmId Registered algorithm id (1 = ML-DSA-87 on the current testnet).
    /// @return pubkey Registered public key (2592 bytes for ML-DSA-87).
    function pqcKeyStatus(address account)
        external view returns (bool registered, uint8 algorithmId, bytes memory pubkey);
}
