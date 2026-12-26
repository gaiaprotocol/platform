// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @notice Answers for names below the one a resolver is set on (ENSIP-10).
interface IExtendedResolver {
    /// @param name The whole name, in DNS wire format.
    /// @param data The call a client would make for one record, such as addr(node).
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory);
}

/// @notice The Ethereum address of a name (ENSIP-1).
interface IAddrResolver {
    event AddrChanged(bytes32 indexed node, address a);

    function addr(bytes32 node) external view returns (address payable);
}

/// @notice The address of a name on any chain (ENSIP-9).
interface IAddressResolver {
    event AddressChanged(bytes32 indexed node, uint256 coinType, bytes newAddress);

    function addr(bytes32 node, uint256 coinType) external view returns (bytes memory);
}
