// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {EIP7702Utils} from "@openzeppelin/contracts/account/utils/EIP7702Utils.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IAddressResolver, IAddrResolver, IExtendedResolver} from "./IResolvers.sol";

/// @title Gaia Names on ENS
/// @notice The ENS resolver of gaiaprotocol.eth. It answers for the names under it, such as
/// athena.gaiaprotocol.eth, with the address that their holder recorded here.
///
/// A holder is a wallet with at least one of The Gods. Only the holder changes what their name
/// answers, with a transaction of their own. The name answers for as long as they have a god.
/// Without one it answers nothing, and others can claim it.
///
/// Gaia's API decides who may claim which name, because that is where names are registered. It
/// signs a voucher for one name and one wallet. No voucher can touch a name whose holder has a
/// god, so breaking into the API is not enough to send anyone's money elsewhere.
///
/// Whoever owns gaiaprotocol.eth can point it at another resolver than this one. That is how
/// ENS works, and nothing in this contract can prevent it.
contract GaiaNames is
    IExtendedResolver,
    IAddrResolver,
    IAddressResolver,
    IERC165,
    EIP712,
    Ownable2Step
{
    struct Record {
        // The wallet with a god that the name belongs to.
        address holder;
        // Where the name points. Zero stands for the holder, which saves a storage slot.
        address target;
    }

    bytes32 public constant CLAIM_TYPEHASH =
        keccak256("Claim(string label,address holder,uint256 deadline)");

    /// @dev Coin type of Ethereum itself (ENSIP-9).
    uint256 private constant ETHEREUM = 60;

    /// @dev Coin type of any EVM chain (ENSIP-19).
    uint256 private constant ANY_EVM_CHAIN = 0x80000000;

    /// @notice The Gods.
    IERC721 public immutable gods;

    /// @notice The ENS node of gaiaprotocol.eth.
    bytes32 public immutable rootNode;

    /// @notice The resolver that has the records of gaiaprotocol.eth itself.
    address public immutable rootResolver;

    /// @notice Whose vouchers count: the key of Gaia's API.
    address public signer;

    mapping(bytes32 node => Record) private _records;
    mapping(address holder => string label) private _labels;

    event Claimed(bytes32 indexed node, address indexed holder, string label);
    event Released(bytes32 indexed node, address indexed holder, string label);
    event SignerChanged(address signer);

    error VoucherExpired();
    error WrongVoucher();
    error EmptyLabel();
    error NoGod();
    error NameHeld(address holder);
    error NotYourName();
    error NoTarget();
    error OwnerNeeded();
    error UnsupportedResolverProfile(bytes4 selector);

    constructor(
        IERC721 gods_,
        bytes32 rootNode_,
        address rootResolver_,
        address signer_,
        address owner_
    ) EIP712("Gaia Names", "1") Ownable(owner_) {
        gods = gods_;
        rootNode = rootNode_;
        rootResolver = rootResolver_;
        _setSigner(signer_);
    }

    // For holders

    /// @notice Puts a name on ENS, in place of the one the caller has here.
    /// @param label The name without its ending, such as "athena".
    /// @param target Where the name should point.
    /// @param deadline Until when the voucher counts.
    /// @param voucher The API's signature over the label, the caller and the deadline.
    function claim(string calldata label, address target, uint256 deadline, bytes calldata voucher)
        external
    {
        if (block.timestamp > deadline) revert VoucherExpired();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(CLAIM_TYPEHASH, keccak256(bytes(label)), msg.sender, deadline))
        );
        if (ECDSA.recoverCalldata(digest, voucher) != signer) revert WrongVoucher();
        if (bytes(label).length == 0) revert EmptyLabel();
        if (!_hasGod(msg.sender)) revert NoGod();

        bytes32 node = _nodeOf(label);
        address before = _records[node].holder;
        if (before != msg.sender) {
            if (before != address(0)) {
                if (_hasGod(before)) revert NameHeld(before);
                _release(before);
            }
            _release(msg.sender);
            _records[node].holder = msg.sender;
            _labels[msg.sender] = label;
            emit Claimed(node, msg.sender, label);
        }
        _point(node, target);
    }

    // A wallet has one name here, but says which one it means. So its owner sees that before they
    // sign, and a page that was left open cannot change the name that came after.

    /// @notice Points the caller's name at another address.
    function point(string calldata label, address target) external {
        _point(_callersNode(label), target);
    }

    /// @notice Takes the caller's name off ENS.
    function release(string calldata label) external {
        _callersNode(label);
        _release(msg.sender);
    }

    // For the owner

    /// @notice Changes whose vouchers count. The zero address stops all new claims.
    function setSigner(address signer_) external onlyOwner {
        _setSigner(signer_);
    }

    /// @notice Refuses. Without an owner, nobody could replace the API's key.
    function renounceOwnership() public pure override {
        revert OwnerNeeded();
    }

    // For apps

    /// @notice What is recorded for a name, and whether it answers now.
    function recordOf(bytes32 node)
        external
        view
        returns (address holder, address target, bool live)
    {
        Record storage record = _records[node];
        holder = record.holder;
        target = record.target == address(0) ? holder : record.target;
        live = holder != address(0) && _hasGod(holder);
    }

    /// @notice The name that a wallet has here, without its ending. Empty when it has none.
    function labelOf(address holder) external view returns (string memory) {
        return _labels[holder];
    }

    // For ENS

    /// @inheritdoc IExtendedResolver
    /// @dev The first argument of every record call is the node, so the name is not needed.
    function resolve(bytes calldata, bytes calldata data) external view returns (bytes memory) {
        bytes4 selector = bytes4(data[:4]);
        bytes32 node = bytes32(data[4:36]);
        if (node == rootNode) return Address.functionStaticCall(rootResolver, data);
        if (selector == IAddrResolver.addr.selector) return abi.encode(_targetOf(node));
        if (selector == IAddressResolver.addr.selector) {
            return abi.encode(_addressOn(_targetOf(node), uint256(bytes32(data[36:68]))));
        }
        // text(bytes32,string) and contenthash(bytes32): no name here has these.
        if (selector == 0x59d1d43c || selector == 0xbc1c58d1) return abi.encode("");
        revert UnsupportedResolverProfile(selector);
    }

    /// @inheritdoc IAddrResolver
    function addr(bytes32 node) external view returns (address payable) {
        if (node == rootNode) return IAddrResolver(rootResolver).addr(node);
        return payable(_targetOf(node));
    }

    /// @inheritdoc IAddressResolver
    function addr(bytes32 node, uint256 coinType) external view returns (bytes memory) {
        if (node == rootNode) return IAddressResolver(rootResolver).addr(node, coinType);
        return _addressOn(_targetOf(node), coinType);
    }

    /// @inheritdoc IERC165
    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IERC165).interfaceId
            || interfaceId == type(IExtendedResolver).interfaceId
            || interfaceId == type(IAddrResolver).interfaceId
            || interfaceId == type(IAddressResolver).interfaceId;
    }

    function _setSigner(address signer_) private {
        signer = signer_;
        emit SignerChanged(signer_);
    }

    function _point(bytes32 node, address target) private {
        if (target == address(0)) revert NoTarget();
        _records[node].target = target == msg.sender ? address(0) : target;
        _announce(node, target);
    }

    /// @dev Does nothing when the wallet has no name.
    function _release(address holder) private {
        string memory label = _labels[holder];
        if (bytes(label).length == 0) return;
        bytes32 node = _nodeOf(label);
        delete _labels[holder];
        delete _records[node];
        emit Released(node, holder, label);
        _announce(node, address(0));
    }

    /// @dev Tells those who keep a copy of ENS where a name points now. They may listen for either
    /// of the first two, so ENSIP-9 asks for both. The last one is for all other EVM chains. It
    /// holds until a contract comes to the target or goes, which nobody tells this one about.
    function _announce(bytes32 node, address target) private {
        emit AddressChanged(node, ETHEREUM, _addressOn(target, ETHEREUM));
        emit AddrChanged(node, target);
        emit AddressChanged(node, ANY_EVM_CHAIN, _addressOn(target, ANY_EVM_CHAIN));
    }

    /// @dev Refuses names that the caller does not have.
    function _callersNode(string memory label) private view returns (bytes32 node) {
        node = _nodeOf(label);
        if (_records[node].holder != msg.sender) revert NotYourName();
    }

    function _nodeOf(string memory label) private view returns (bytes32) {
        return keccak256(abi.encode(rootNode, keccak256(bytes(label))));
    }

    function _hasGod(address wallet) private view returns (bool) {
        return gods.balanceOf(wallet) != 0;
    }

    /// @dev Zero when the name answers nothing.
    function _targetOf(bytes32 node) private view returns (address) {
        Record storage record = _records[node];
        address holder = record.holder;
        if (holder == address(0) || !_hasGod(holder)) return address(0);
        return record.target == address(0) ? holder : record.target;
    }

    /// @dev Someone with the key of a wallet has the same address on every EVM chain. A contract
    /// may not be theirs elsewhere, so a name that points to one answers for Ethereum only. A
    /// contract that is not here yet, or only on another chain, cannot be told from a wallet.
    /// Gaia's site looks for one on Base, the only other chain that people sign in from, and warns
    /// them.
    function _addressOn(address target, uint256 coinType) private view returns (bytes memory) {
        // ENSIP-11: EVM chains are 0x80000000 plus the chain ID. ENSIP-19: plus 0 for any of them.
        bool otherEvmChain = coinType >> 31 == 1;
        if (target == address(0)) return "";
        if (coinType == ETHEREUM || (otherEvmChain && _hasKey(target))) {
            return abi.encodePacked(target);
        }
        return "";
    }

    /// @dev Also for wallets that lend their address some code but keep their key (EIP-7702).
    function _hasKey(address account) private view returns (bool) {
        return account.code.length == 0 || EIP7702Utils.fetchDelegate(account) != address(0);
    }
}
