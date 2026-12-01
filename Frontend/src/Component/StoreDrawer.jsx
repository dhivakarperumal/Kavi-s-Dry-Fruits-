import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { FaHeart, FaShoppingCart, FaTimes, FaTrash } from "react-icons/fa";
import { useStore } from "../Context/StoreContext";

const StoreDrawer = () => {
  const {
    activeStoreDrawer,
    openStoreDrawer,
    closeStoreDrawer,
    user,
    cartItems,
    favItems,
    increaseQuantity,
    decreaseQuantity,
    removeItem,
    removeFavItem,
    addToCart,
  } = useStore();
  const navigate = useNavigate();
  const isOpen = activeStoreDrawer === "cart" || activeStoreDrawer === "wishlist";
  const isCart = activeStoreDrawer === "cart";
  const items = isCart ? cartItems : favItems;
  const cartTotal = cartItems.reduce(
    (total, item) => total + Number(item.price || 0) * Number(item.quantity || 1),
    0
  );
  const itemCount = items.reduce(
    (total, item) => total + (isCart ? Number(item.quantity || 1) : 1),
    0
  );

  useEffect(() => {
    if (!isOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeStoreDrawer();
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closeStoreDrawer]);

  if (!isOpen) return null;

  const continueShopping = () => {
    closeStoreDrawer();
    navigate("/shop");
  };

  const addWishlistItemToCart = (item) => {
    const isCombo = item.category === "Combo" || item.type === "combo";
    addToCart({
      ...item,
      id: item.productId || item.id,
      qty: 1,
      selectedWeight: item.selectedWeight || (isCombo ? "Combo" : item.weights?.[0] || "100g"),
      image: item.image || item.imageUrl,
    });
    openStoreDrawer("cart");
  };

  return (
    <div className="fixed inset-0 z-[140]">
      <button
        type="button"
        aria-label="Close panel"
        onClick={closeStoreDrawer}
        className="absolute inset-0 h-full w-full cursor-default bg-black/45 backdrop-blur-[1px] animate-[store-overlay-in_200ms_ease-out]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="store-drawer-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-[440px] animate-[store-drawer-in_250ms_ease-out] flex-col bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between bg-green-700 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            {isCart ? <FaShoppingCart className="text-xl" /> : <FaHeart className="text-xl" />}
            <div>
              <h2 id="store-drawer-title" className="text-lg font-bold">
                {isCart ? "Your Cart" : "Your Wishlist"}
              </h2>
              <p className="text-xs text-white/85">
                {itemCount} {itemCount === 1 ? "item" : "items"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeStoreDrawer}
            aria-label="Close"
            className="rounded-full p-2 text-white/90 transition hover:bg-white/15 hover:text-white"
          >
            <FaTimes />
          </button>
        </header>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-green-50 text-3xl text-green-600">
              {isCart ? <FaShoppingCart /> : <FaHeart />}
            </div>
            <h3 className="text-lg font-semibold text-gray-800">
              Your {isCart ? "cart" : "wishlist"} is empty
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              {isCart ? "Add something delicious to get started." : "Save your favorite products to find them here."}
            </p>
            {!isCart && !user && (
              <button
                type="button"
                onClick={() => {
                  closeStoreDrawer();
                  navigate("/login");
                }}
                className="mt-5 text-sm font-semibold text-green-700 hover:underline"
              >
                Sign in to use your wishlist
              </button>
            )}
            <button
              type="button"
              onClick={continueShopping}
              className="mt-6 rounded-lg bg-green-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-800"
            >
              Continue Shopping
            </button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5">
              <ul className="divide-y divide-gray-100">
                {items.map((item, index) => {
                  const image = Array.isArray(item.image)
                    ? item.image[0]
                    : item.image || item.imageUrl || item.images?.[0];
                  const key = item.docId || item.productId || item.id || `${item.name}-${index}`;

                  return (
                    <li key={key} className="flex gap-3 py-5">
                      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-green-100 bg-green-50">
                        {image ? (
                          <img src={image} alt={item.name || "Product"} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-green-700">
                            {isCart ? <FaShoppingCart /> : <FaHeart />}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate font-semibold text-gray-800">{item.name}</h3>
                        {item.selectedWeight && (
                          <p className="mt-1 text-xs text-gray-500">{item.selectedWeight}</p>
                        )}
                        <p className="mt-2 font-semibold text-green-700">
                          ₹{Number(item.price || 0).toFixed(2)}
                        </p>
                        {isCart ? (
                          <div className="mt-2 flex w-fit items-center overflow-hidden rounded-md border border-gray-200">
                            <button
                              type="button"
                              aria-label={`Decrease ${item.name} quantity`}
                              onClick={() => decreaseQuantity(item)}
                              disabled={Number(item.quantity || 1) <= 1}
                              className="px-2.5 py-1 text-gray-700 hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              −
                            </button>
                            <span className="min-w-8 border-x border-gray-200 px-2 py-1 text-center text-sm">
                              {item.quantity || 1}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${item.name} quantity`}
                              onClick={() => increaseQuantity(item)}
                              className="px-2.5 py-1 text-gray-700 hover:bg-green-50"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => addWishlistItemToCart(item)}
                            className="mt-2 text-xs font-semibold text-green-700 hover:underline"
                          >
                            Add to cart
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => isCart ? removeItem(item.docId) : removeFavItem(item.productId)}
                        className="h-fit p-2 text-gray-400 transition hover:text-red-600"
                      >
                        <FaTrash className="text-sm" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {isCart ? (
              <footer className="border-t border-gray-100 bg-white px-5 py-5 shadow-[0_-8px_24px_rgba(0,0,0,0.04)]">
                <div className="mb-4 flex items-center justify-between text-base font-bold text-gray-900">
                  <span>Subtotal</span>
                  <span>₹{cartTotal.toFixed(2)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    closeStoreDrawer();
                    navigate("/checkout");
                  }}
                  className="w-full rounded-lg bg-green-700 px-4 py-3 font-semibold text-white transition hover:bg-green-800"
                >
                  Proceed to Checkout
                </button>
                <button
                  type="button"
                  onClick={continueShopping}
                  className="mt-3 w-full py-2 text-sm font-semibold text-green-700 hover:underline"
                >
                  Continue Shopping
                </button>
              </footer>
            ) : (
              <footer className="border-t border-gray-100 px-5 py-4">
                <button
                  type="button"
                  onClick={continueShopping}
                  className="w-full rounded-lg bg-green-700 px-4 py-3 font-semibold text-white transition hover:bg-green-800"
                >
                  Continue Shopping
                </button>
              </footer>
            )}
          </>
        )}
      </aside>
    </div>
  );
};

export default StoreDrawer;