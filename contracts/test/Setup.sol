// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Test} from "forge-std/Test.sol";
import {GaiaNames} from "../src/GaiaNames.sol";
import {IAddressResolver, IAddrResolver} from "../src/IResolvers.sol";

contract Gods is ERC721("The Gods", "GODS") {
    uint256 private _next;

    function mint(address to) external returns (uint256 id) {
        id = _next++;
        _mint(to, id);
    }
}

/// @dev Stands in for the resolver that has the records of gaiaprotocol.eth today.
contract RootResolver {
    address private _addr;

    error NotThisOne();

    constructor(address addr_) {
        _addr = addr_;
    }

    function addr(bytes32) external view returns (address payable) {
        return payable(_addr);
    }

    function addr(bytes32, uint256 coinType) external view returns (bytes memory) {
        return coinType == 60 ? abi.encodePacked(_addr) : bytes("");
    }

    function text(bytes32, string calldata key) external pure returns (string memory) {
        return string.concat("the ", key, " of Gaia");
    }

    function contenthash(bytes32) external pure returns (bytes memory) {
        revert NotThisOne();
    }
}

abstract contract Setup is Test {
    bytes32 internal constant EIP712_DOMAIN = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );
    bytes32 internal constant CLAIM =
        keccak256("Claim(string label,address holder,uint256 deadline)");
    uint256 internal constant ETHEREUM = 60;
    uint256 internal constant ANY_EVM_CHAIN = 0x80000000;

    Gods internal gods;
    GaiaNames internal names;
    bytes32 internal root = vm.ensNamehash("gaiaprotocol.eth");
    address internal gaia = makeAddr("gaia");
    address internal api;
    uint256 internal apiKey;

    function setUp() public virtual {
        gods = new Gods();
        (api, apiKey) = makeAddrAndKey("api");
        names = new GaiaNames(gods, root, address(new RootResolver(gaia)), api, gaia);
    }

    function godHolder(string memory who) internal returns (address wallet) {
        wallet = makeAddr(who);
        gods.mint(wallet);
    }

    function nodeOf(string memory label) internal view returns (bytes32) {
        return keccak256(abi.encodePacked(root, keccak256(bytes(label))));
    }

    /// @dev Written out by hand, so that a mistake in the contract's own hashing shows.
    function voucherBy(uint256 key, string memory label, address holder, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        bytes32 domain = keccak256(
            abi.encode(
                EIP712_DOMAIN,
                keccak256("Gaia Names"),
                keccak256("1"),
                block.chainid,
                address(names)
            )
        );
        bytes32 claim = keccak256(abi.encode(CLAIM, keccak256(bytes(label)), holder, deadline));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(key, keccak256(abi.encodePacked(hex"1901", domain, claim)));
        return abi.encodePacked(r, s, v);
    }

    function claimAs(address holder, string memory label, address target) internal {
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory voucher = voucherBy(apiKey, label, holder, deadline);
        vm.prank(holder);
        names.claim(label, target, deadline, voucher);
    }

    function claimAs(address holder, string memory label) internal {
        claimAs(holder, label, holder);
    }

    /// @dev Asks the way ENS clients do for names under gaiaprotocol.eth.
    function ask(string memory label, bytes memory record) internal view returns (bytes memory) {
        bytes memory wire = abi.encodePacked(
            uint8(bytes(label).length), label, uint8(12), "gaiaprotocol", uint8(3), "eth", uint8(0)
        );
        return names.resolve(wire, record);
    }

    // Those who ask the contract itself hear the same.

    function answer(string memory label) internal view returns (address target) {
        bytes32 node = nodeOf(label);
        target = abi.decode(
            ask(label, abi.encodeWithSelector(IAddrResolver.addr.selector, node)), (address)
        );
        assertEq(names.addr(node), target, "asked directly");
    }

    function answerOn(string memory label, uint256 coinType)
        internal
        view
        returns (bytes memory target)
    {
        bytes32 node = nodeOf(label);
        target = abi.decode(
            ask(label, abi.encodeWithSelector(IAddressResolver.addr.selector, node, coinType)),
            (bytes)
        );
        assertEq(names.addr(node, coinType), target, "asked directly");
    }
}
