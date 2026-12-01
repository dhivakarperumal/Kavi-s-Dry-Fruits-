import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { FaStar, FaPlus, FaMinus, FaHeart } from "react-icons/fa";
import { useStore } from "../Context/StoreContext";
import PageHeader from "../Component/PageHeader";
import Testimonials from "../Shop/Testimonials";
import { toast } from "react-hot-toast";
import { Helmet } from "react-helmet-async";
import LodingPage from "../Component/LoadingPage";
import api from "../services/api";
import { isLowStock, getProductCartUsage } from "../utils/stockUtils";
import { getComboPrice, normalizeCombo } from "../utils/catalog";

const getMetaDescription = (value) => {
  const description = String(value || "").replace(/\s+/g, " ").trim();
  return description.length > 155 ? `${description.slice(0, 152).trimEnd()}...` : description;
};

const SingleComboProduct = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { allProducts, addToCart, addToFav, loadingProducts, cartItems, openStoreDrawer } = useStore();

  const [product, setProduct] = useState(null);
  const [productLoading, setProductLoading] = useState(true);
  const [productLoadError, setProductLoadError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [selectedImage, setSelectedImage] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [reviewInput, setReviewInput] = useState({ user: "", comment: "" });

  // Zoom state (add near other useState calls)
  const [zoomed, setZoomed] = useState(false);
  const [backgroundPosition, setBackgroundPosition] = useState("50% 50%");
  const zoomLevel = 2;

  // call on mouse move / on mouse enter / on mouse leave
  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setBackgroundPosition(`${x}% ${y}%`);
  };


  useEffect(() => {
    if (!id) return;
    const selected = allProducts.find((item) =>
      (String(item.id) === String(id) || String(item.productId) === String(id)) &&
      (item.category === "Combo" || item.type === "combo")
    );

    if (selected) {
      setProduct(selected);
      setSelectedImage(selected.images?.[0] || "");
      setQuantity(1);
      setProductLoading(false);
      setProductLoadError(false);
      return;
    }

    const existsAsProduct = allProducts.find((item) =>
      String(item.id) === String(id) || String(item.productId) === String(id)
    );
    if (existsAsProduct) {
      navigate(`/shop/${existsAsProduct.id}`, { replace: true });
      return;
    }

    let active = true;
    setProduct(null);
    setProductLoading(true);
    setProductLoadError(false);
    window.scrollTo(0, 0);

    api.get(`/combos/${encodeURIComponent(id)}`, { timeout: 8000 })
      .then(({ data }) => {
        if (!active) return;
        const fetchedCombo = normalizeCombo(data);
        setProduct(fetchedCombo);
        setSelectedImage(fetchedCombo.images?.[0] || "");
        setQuantity(1);
      })
      .catch((error) => {
        if (!active) return;
        if (error?.response?.status !== 404) {
          console.error("Combo detail request failed:", error);
          setProductLoadError(true);
        }
      })
      .finally(() => {
        if (active) setProductLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, allProducts, navigate, retryCount]);

  if (productLoading || (!product && loadingProducts)) {
    return <LodingPage />;
  }

  if (!product) {
    return (
      <div className="text-center mt-10 mb-16 font-semibold">
        <p className="text-red-600">{productLoadError ? "Unable to load this combo right now." : "Combo product not found."}</p>
        {productLoadError && (
          <button
            type="button"
            className="mt-4 rounded bg-green1 px-4 py-2 text-white"
            onClick={() => setRetryCount((count) => count + 1)}
          >
            Try again
          </button>
        )}
      </div>
    );
  }

  // --- Pricing Logic (robust fallback for MySQL combos) ---
  // comboDetails stores {mrp, offerPrice, totalWeight} but may be empty
  const mrp = Number(product.mrp) || Number(product.comboDetails?.mrp) || getComboPrice(product);
  const offerPrice = getComboPrice(product) || mrp;
  const averageRating = product.rating ? Number(product.rating).toFixed(1) : "4.5";
  const comboStock = Number(product.stock ?? product.totalStock ?? 0);
  const isOutOfStock = comboStock <= 0;
  const lowStock = !isOutOfStock && isLowStock(comboStock, true);
  const metaDescription = getMetaDescription(
    `Buy ${product.name}, a premium dry fruit combo from Kavi's Dry Fruits. ${product.description || "Carefully selected, packed and delivered across Tamil Nadu and India."}`
  );
  const cartUsage = getProductCartUsage(cartItems, product);
  const canFulfill = !isOutOfStock && (quantity + cartUsage <= comboStock);

  // --- Quantity Handlers ---
  const increaseQty = () => {
    if (quantity + 1 + cartUsage > comboStock) {
      if (cartUsage > 0) {
        toast.error(`Only ${comboStock} units available in stock (${cartUsage} already in your cart)`);
      } else {
        toast.error(`Only ${comboStock} units available in stock`);
      }
      return;
    }
    setQuantity((q) => q + 1);
  };
  const decreaseQty = () => setQuantity((q) => (q > 1 ? q - 1 : 1));

  // --- Cart & Favorite Handlers ---
  const handleAddToCart = () => {
    if (isOutOfStock) return toast.error("This product is out of stock.");
    if (quantity + cartUsage > comboStock) {
      if (cartUsage > 0) {
        return toast.error(`Only ${comboStock} units available in stock (${cartUsage} already in your cart).`);
      }
      return toast.error(`Only ${comboStock} units available in stock.`);
    }
    const weight = product.weights?.[0] || product.comboDetails?.totalWeight || product.totalWeight || 'Combo';
    addToCart({
      ...product,
      price: offerPrice,
      qty: quantity,
      image: product.images?.[0],
      selectedWeight: weight,
    });
    openStoreDrawer("cart");
  };

  const handleAddToFav = () => {
    addToFav({
      id: product.id,
      name: product.name,
      image: product.images?.[0],
      price: offerPrice,
    });
    openStoreDrawer("wishlist");

  };

  // --- Review Submission (MySQL API, no Firebase) ---
  const handleReviewSubmit = async () => {
    if (!reviewInput.user || !reviewInput.comment) {
      toast.error("Please fill all review fields!");
      return;
    }

    const newReview = {
      user: reviewInput.user,
      comment: reviewInput.comment,
      date: new Date().toISOString().split("T")[0],
    };

    try {
      // Use MySQL API endpoint for combo reviews
      await api.post(`/combos/${product.id}/review`, newReview);
      toast.success("Review added successfully!");
      setProduct((prev) => ({
        ...prev,
        reviews: [...(prev.reviews || []), newReview],
      }));
      setReviewInput({ user: "", comment: "" });
    } catch (error) {
      console.error("Error adding review:", error);
      // Still update local state even if API fails
      setProduct((prev) => ({
        ...prev,
        reviews: [...(prev.reviews || []), newReview],
      }));
      setReviewInput({ user: "", comment: "" });
      toast.success("Review saved locally!");
    }
  };

  return (
    <>
      <Helmet>
        <title>{product.name} | Dry Fruit Gift Combo | Kavi's Dry Fruits</title>

        <meta
          name="description"
          content={metaDescription}
        />

        <link rel="canonical" href={`https://kavisdryfruits.com/combos/${product.id}/`} />

        <meta property="og:title" content={`${product.name} | Kavi's Dry Fruits`} />
        <meta property="og:description" content={metaDescription} />
        <meta property="og:image" content={(product.images?.[0] || "https://kavisdryfruits.com/Kavi_logo.png").replace(/^http:\/\/(?:www\.)?kavisdryfruits\.com\//i, "https://kavisdryfruits.com/")} />
        <meta property="og:url" content={`https://kavisdryfruits.com/combos/${product.id}/`} />
        <meta property="og:type" content="product" />
        <meta name="twitter:card" content="summary_large_image" />
        {offerPrice > 0 && (
          <script type="application/ld+json">
            {JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Product",
              name: product.name,
              description: product.description || `Premium dry fruit combo from Kavi's Dry Fruits.`,
              image: product.images?.filter(Boolean).map((image) => image.replace(/^http:\/\/(?:www\.)?kavisdryfruits\.com\//i, "https://kavisdryfruits.com/")),
              brand: { "@type": "Brand", name: "Kavi's Dry Fruits" },
              offers: {
                "@type": "Offer",
                url: `https://kavisdryfruits.com/combos/${product.id}/`,
                priceCurrency: "INR",
                price: offerPrice,
                availability: isOutOfStock ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
                seller: { "@type": "Organization", name: "Kavi's Dry Fruits" },
              },
            })}
          </script>
        )}
      </Helmet>

      <PageHeader title="Product Details" subtitle="Combos" curpage={product.name} />

      <section className="bg-green4 pb-10">
        {/* Section Title */}
        <div className="text-center py-10">
          <h2 className="text-2xl font-bold mb-4">
            Product <span className="text-primary">Details</span>
          </h2>
          <div className="w-[80%] sm:w-[40%] md:w-[17%] h-[2px] border-b-2 border-dashed border-green1 mx-auto"></div>
        </div>

        {/* Product Info */}
        <div className="bg-white border-2 border-primary rounded-xl p-4 sm:p-6 mx-4 sm:mx-10 lg:mx-20">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:border-2 md:border-dashed md:border-primary rounded-lg">

            {/* Images (with hover/tap zoom) */}
            <div className="flex flex-col items-center border-dashed border-primary md:rounded-xl p-4">
              <div className="relative w-full">
                {lowStock && (
                  <span className="absolute top-2 left-2 bg-amber-500 text-white text-xs font-semibold px-3 py-1 rounded-full shadow z-20">
                    ⚡ Only {comboStock} left
                  </span>
                )}
                <img
                  src={selectedImage}
                  alt={product.name}
                  className="w-full h-[26rem] mt-1 md:mt-5 sm:h-[32rem] object-contain rounded-lg bg-white cursor-zoom-in"
                  width="640"
                  height="640"
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  onMouseEnter={() => setZoomed(true)}
                  onMouseLeave={() => setZoomed(false)}
                  onMouseMove={handleMouseMove}
                  onTouchStart={() => setZoomed((z) => !z)} // toggle on mobile tap
                />

                {/* Zoom pane (desktop only) */}
                {zoomed && (
                  <div
                    className="hidden md:block absolute top-2 left-full ml-6 w-[min(600px,calc(100vw-2rem))] h-[36rem] border rounded-lg overflow-hidden shadow-lg bg-white z-40"
                    style={{
                      backgroundImage: `url(${selectedImage})`,
                      backgroundRepeat: "no-repeat",
                      backgroundSize: `${zoomLevel * 100}%`,
                      backgroundPosition: backgroundPosition,
                    }}
                    onMouseMove={handleMouseMove}
                  />
                )}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 pt-6 mt-1 md:mt-5 px-4">
                {product.images?.map((img, idx) => (
                  <img
                    key={idx}
                    src={img}
                    onClick={() => setSelectedImage(img)}
                    className={`w-16 h-16 object-cover border rounded-lg cursor-pointer ${selectedImage === img ? "border-green-600" : "border-2 border-green-200"
                      }`}
                    alt={`thumb-${idx}`}
                  />
                ))}
              </div>
            </div>


            {/* Details */}
            <div className="p-2 sm:p-4">
              <h2 className="text-xl sm:text-2xl font-bold text-black">{product.name}</h2>
              { (product.weights?.[0] || product.totalWeight || product.comboDetails?.totalWeight) && (
                <p className="text-green-700 font-medium text-sm">
                  Total Weight: {product.weights?.[0] || product.totalWeight || product.comboDetails?.totalWeight}
                </p>
              )}

              <div className="flex items-center gap-2 mt-2 text-primary">
                {[...Array(5)].map((_, i) => (
                  <FaStar
                    key={i}
                    className={
                      i < Math.round(product.rating)
                        ? "text-primary"
                        : "text-gray-300"
                    }
                  />
                ))}
                <span className="text-gray-700 text-sm">
                  ({averageRating}/5) - {product.reviews?.length || 0} Reviews
                </span>
              </div>

              {product.combos?.length > 0 && (
                <div className="mt-3">
                  <p className="font-bold text-green-800">Combo Includes:</p>
                  <ul className="list-disc list-inside text-gray-700 mt-1">
                    {product.combos.map((item, idx) => (
                      <li key={idx}>
                        {typeof item === 'object' ? `${item.name} (${item.weight || 'N/A'})` : item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Price */}
              <p className="text-lg font-semibold mt-4">
                Price:{" "}
                <span className="line-through text-gray-400">₹{mrp}</span>{" "}
                <span className="text-primary text-lg md:text-xl font-bold">
                  ₹{offerPrice}
                </span>{" "}
                <span className="text-xs md:text-sm text-gray-500">
                  (You save ₹{mrp - offerPrice})
                </span>
              </p>

              {isOutOfStock ? (
                <p className="mt-2 text-red-600 font-semibold">Out of Stock</p>
              ) : quantity > comboStock ? (
                <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">
                  ⚠️ Requested quantity exceeds available stock ({comboStock} units available).
                </div>
              ) : lowStock ? (
                <div className="mt-2 p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-700 text-sm font-medium">
                  ⚡ Hurry! Only {comboStock} left in stock!
                </div>
              ) : null}

              {/* Quantity */}
              <div className="mt-4 flex items-center gap-3">
                <div className="bg-primary text-white flex items-center border rounded-md overflow-hidden">
                  <button onClick={decreaseQty} className="px-3 py-2 font-bold">
                    <FaMinus />
                  </button>
                  <span className="px-4 font-semibold">
                    {String(quantity).padStart(2, "0")}
                  </span>
                  <button onClick={increaseQty} className="px-3 py-2 font-bold">
                    <FaPlus />
                  </button>
                </div>
              </div>

              {/* Buttons */}
              <div className="flex flex-wrap gap-4 mt-6">
                <button
                  onClick={handleAddToCart}
                  className={`px-6 py-2 rounded-lg font-semibold transition ${
                    !canFulfill
                      ? "bg-gray-400 text-white cursor-not-allowed"
                      : "bg-primary text-white hover:bg-green-700 cursor-pointer"
                  }`}
                  disabled={!canFulfill}
                >
                  {!canFulfill && !isOutOfStock ? `Insufficient Stock (Max ${comboStock})` : "Add to Cart"}
                </button>

                <button
                  onClick={() => {
                    if (!canFulfill) {
                      toast.error(`Only ${comboStock} units available in stock.`);
                      return;
                    }
                    const checkoutProduct = {
                      ...product,
                      quantity,
                      price: offerPrice,
                      img: product.images[0],
                      selectedWeight: product.weights?.[0] || product.comboDetails?.totalWeight || product.totalWeight || 'Combo',
                    };
                    navigate("/checkout", { state: { checkoutProduct } });
                  }}
                  className={`border px-6 py-2 rounded-lg font-semibold ${
                    !canFulfill
                      ? "border-gray-400 text-gray-400 cursor-not-allowed"
                      : "border-green-600 text-primary hover:bg-green-50 cursor-pointer"
                  }`}
                  disabled={!canFulfill}
                >
                  Buy Now
                </button>

                <button
                  onClick={handleAddToFav}
                  className="border border-green1 text-primary p-3 rounded-full cursor-pointer"
                >
                  <FaHeart />
                </button>
              </div>

              {/* Highlights */}
              <div className="grid grid-cols-2 sm:grid-cols-4 pt-3 gap-4 mt-6 text-center text-sm text-green-700 border-t-2 border-dashed border-green1">
                {[
                  { img: "/images/New folder/New folder/healthy-heart.png", text: "Healthy Heart" },
                  { img: "/images/New folder/New folder/vitamins.png", text: "High Nutrition" },
                  { img: "/images/New folder/New folder/gluten-free.png", text: "Gluten Free" },
                  { img: "/images/New folder/New folder/sugar-free.png", text: "Cholesterol Free" },
                ].map((item, idx) => (
                  <div key={idx}>
                    <img
                      src={item.img}
                      alt={item.text}
                      className="mx-auto w-16 h-16 border border-dashed border-green1 rounded-full p-3"
                    />
                    {item.text}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Description & Benefits */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-8 border-2 border-dashed border-green1 p-4 rounded-lg">
            <div>
              <h3 className="font-bold text-lg mb-2">Product Description</h3>
              <p className="text-gray-700 mb-4">{product.description}</p>
            </div>

            <div>
              <h3 className="font-bold text-lg mb-2">Health Benefits</h3>
              <ul className="list-decimal list-inside text-sm text-gray-700 space-y-1">
                {product.health_benefits?.map((benefit, idx) => (
                  <li key={idx}>{benefit}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Review Section */}
        <div className="w-full px-4 sm:px-10 md:px-0 mt-10 flex justify-center">
          <div className="w-full max-w-2xl bg-white shadow-lg border border-green-200 rounded-lg p-6">
            <h3 className="font-bold text-2xl mb-4 text-green-700 flex items-center gap-2">
              <FaStar className="text-yellow-500" /> Share Your Review
            </h3>
            <div className="flex flex-col gap-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Your name"
                  value={reviewInput.user}
                  onChange={(e) =>
                    setReviewInput({ ...reviewInput, user: e.target.value })
                  }
                  className="w-full p-3 border border-green-400 rounded-md focus:outline-none focus:ring-2 focus:ring-green-600"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Comment <span className="text-red-500">*</span>
                </label>
                <textarea
                  placeholder="Write your honest feedback here..."
                  value={reviewInput.comment}
                  onChange={(e) =>
                    setReviewInput({ ...reviewInput, comment: e.target.value })
                  }
                  className="w-full p-3 border border-green-400 rounded-md h-32 resize-none focus:outline-none focus:ring-2 focus:ring-green-600"
                />
              </div>
              <div className="flex justify-end">
                <button
                  onClick={handleReviewSubmit}
                  className="bg-green-600 hover:bg-green-700 text-white px-6 py-2 rounded-md font-semibold shadow-md transition duration-200"
                >
                  Submit Review
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Reviews Display */}
        <Testimonials reviews={product.reviews || []} />
      </section>
    </>
  );
};

export default SingleComboProduct;
