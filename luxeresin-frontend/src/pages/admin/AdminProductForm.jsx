import { useState, useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import { createProduct } from '../../features/products/productSlice';
import axiosInstance from '../../services/axiosInstance';
import toast from 'react-hot-toast';

const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE_MB = 5;
const ALLOWED_IMAGE_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
]);

const AdminProductForm = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const location = useLocation();

    // EDIT MODE DETECTOR
    const editProduct = location.state?.editProduct;
    const isEditMode = Boolean(editProduct);

    const { loading } = useSelector((state) => state.products || { loading: false });

    const [categories, setCategories] = useState([]);
    const [categoriesLoading, setCategoriesLoading] = useState(true);
    const [isUpdating, setIsUpdating] = useState(false);

    const [formData, setFormData] = useState({
        name: editProduct?.name || '',
        description: editProduct?.description || '',
        basePrice: editProduct?.basePrice ?? '',
        discountPrice: editProduct?.discountPrice ?? '',
        discountPercentage: editProduct?.discountPercentage ?? '',
        category: editProduct?.category?._id || editProduct?.category || '',
        stock: editProduct ? (editProduct.stock ?? (editProduct.inStock ? 5 : 0)) : '',
        colors: Array.isArray(editProduct?.colors) ? editProduct.colors.join(', ') : '',
        leadTimeDays: editProduct?.leadTimeDays ?? 7,
    });

    // Multi-image state: [{ id, file, previewUrl }]
    const [selectedImages, setSelectedImages] = useState([]);
    const selectedImagesRef = useRef([]);

    // Redux se aaye frozen objects ko shallow-clone kiya taaki edit par crash na ho
    const [sizes, setSizes] = useState(
        editProduct?.sizes?.length > 0
            ? editProduct.sizes.map((s) => ({
                  sizeLabel: s.sizeLabel ?? '',
                  priceModifier: s.priceModifier ?? 0,
              }))
            : [{ sizeLabel: 'Standard', priceModifier: 0 }]
    );

    // Edit mode mein existing addons bhi preserve rahenge
    const [addons, setAddons] = useState(
        editProduct?.addons?.length > 0
            ? editProduct.addons.map((a) => ({
                  addonName: a.addonName ?? '',
                  extraPrice: a.extraPrice ?? 0,
              }))
            : []
    );

    useEffect(() => {
        selectedImagesRef.current = selectedImages;
    }, [selectedImages]);

    // Revoke object URLs on unmount to avoid memory leaks
    useEffect(() => {
        return () => {
            selectedImagesRef.current.forEach((item) => {
                if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            });
        };
    }, []);

    // 1. ACTIVE CATEGORIES FETCH KAREIN
    useEffect(() => {
        let isMounted = true;

        const fetchCats = async () => {
            try {
                const res = await axiosInstance.get('/categories');
                if (!isMounted) return;

                if (res.data?.success && Array.isArray(res.data?.data)) {
                    const activeCats = res.data.data;
                    setCategories(activeCats);

                    if (activeCats.length > 0 && !isEditMode) {
                        setFormData((prev) => ({
                            ...prev,
                            category: prev.category || activeCats[0]._id,
                        }));
                    }
                }
            } catch (error) {
                if (isMounted) {
                    console.error('Category fetch error:', error);
                    toast.error('Failed to load categories');
                }
            } finally {
                if (isMounted) {
                    setCategoriesLoading(false);
                }
            }
        };

        fetchCats();
        return () => {
            isMounted = false;
        };
    }, [isEditMode]);

    const handleChange = (e) => {
        setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handleImagesChange = (e) => {
        const pickedFiles = Array.from(e.target.files || []);
        e.target.value = '';
        if (pickedFiles.length === 0) return;

        const remainingSlots = MAX_IMAGES - selectedImages.length;
        if (remainingSlots <= 0) {
            toast.error(`Maximum ${MAX_IMAGES} images allowed per artifact.`);
            return;
        }

        const validAdditions = [];
        for (const file of pickedFiles) {
            if (validAdditions.length >= remainingSlots) {
                toast(`Only ${MAX_IMAGES} images max — extra files skipped.`, { icon: 'ℹ️' });
                break;
            }
            if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
                toast.error(`${file.name}: Only JPG, PNG, or WEBP allowed.`);
                continue;
            }
            if (file.size > MAX_IMAGE_SIZE_MB * 1024 * 1024) {
                toast.error(`${file.name}: Image must be under ${MAX_IMAGE_SIZE_MB}MB.`);
                continue;
            }

            validAdditions.push({
                id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                file,
                previewUrl: URL.createObjectURL(file),
            });
        }

        if (validAdditions.length > 0) {
            setSelectedImages((prev) => [...prev, ...validAdditions]);
        }
    };

    const handleRemoveImage = (id) => {
        setSelectedImages((prev) => {
            const target = prev.find((img) => img.id === id);
            if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
            return prev.filter((img) => img.id !== id);
        });
    };

    const handleSetCoverImage = (index) => {
        if (index <= 0) return;
        setSelectedImages((prev) => {
            if (index >= prev.length) return prev;
            const next = [...prev];
            const [picked] = next.splice(index, 1);
            next.unshift(picked);
            return next;
        });
        toast.success('Cover image updated! ⭐');
    };

    // Immutable updates (Redux frozen state crash se 100% safe)
    const handleSizeChange = (index, field, value) => {
        setSizes((prev) =>
            prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
        );
    };
    const addSize = () => setSizes((prev) => [...prev, { sizeLabel: '', priceModifier: 0 }]);
    const removeSize = (index) => setSizes((prev) => prev.filter((_, i) => i !== index));

    const handleAddonChange = (index, field, value) => {
        setAddons((prev) =>
            prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
        );
    };
    const addAddon = () => setAddons((prev) => [...prev, { addonName: '', extraPrice: 0 }]);
    const removeAddon = (index) => setAddons((prev) => prev.filter((_, i) => i !== index));

    const handleSubmit = async (e) => {
        e.preventDefault();

        const basePriceNum = Number(formData.basePrice);
        const discountPriceNum = Number(formData.discountPrice) || 0;

        if (!basePriceNum || basePriceNum < 1) {
            return toast.error('Please enter a valid Base Price.');
        }
        if (discountPriceNum > 0 && discountPriceNum >= basePriceNum) {
            return toast.error('Discount Price must be strictly less than Base Price.');
        }

        const normalizedSizes = sizes.map((s) => ({
            sizeLabel: String(s.sizeLabel || '').trim(),
            priceModifier: Number(s.priceModifier) || 0,
        }));

        const normalizedAddons = addons.map((a) => ({
            addonName: String(a.addonName || '').trim(),
            extraPrice: Number(a.extraPrice) || 0,
        }));

        // UPDATE PRODUCT LOGIC (PUT)
        if (isEditMode) {
            if (!formData.category) return toast.error('Category is required!');
            setIsUpdating(true);
            try {
                const stockNum = Number(formData.stock) || 0;
                const updatedData = {
                    name: formData.name.trim(),
                    description: formData.description.trim(),
                    basePrice: basePriceNum,
                    discountPrice: discountPriceNum,
                    discountPercentage: Number(formData.discountPercentage) || 0,
                    category: formData.category,
                    colors: formData.colors
                        ? formData.colors
                              .split(',')
                              .map((c) => c.trim())
                              .filter(Boolean)
                        : [],
                    sizes: normalizedSizes,
                    addons: normalizedAddons,
                    leadTimeDays: Number(formData.leadTimeDays) || 7,
                    stock: stockNum,
                    inStock: stockNum > 0,
                };

                await axiosInstance.put(`/products/${editProduct._id}`, updatedData);
                toast.success('Artifact Updated Successfully! ✏️');
                navigate('/admin/products');
            } catch (error) {
                console.error(error);
                toast.error(error?.response?.data?.message || 'Failed to update artifact');
            } finally {
                setIsUpdating(false);
            }
        }
        // CREATE PRODUCT LOGIC (POST — Multi-Image up to 5)
        else {
            if (selectedImages.length === 0) {
                return toast.error('Please upload at least one high-res artifact image!');
            }
            if (!formData.category) return toast.error('Category is required!');

            const data = new FormData();
            data.append('name', formData.name.trim());
            data.append('description', formData.description.trim());
            data.append('category', formData.category);
            data.append('stock', formData.stock);
            data.append('basePrice', formData.basePrice);

            if (formData.discountPrice) data.append('discountPrice', formData.discountPrice);
            if (formData.discountPercentage) {
                data.append('discountPercentage', formData.discountPercentage);
            }
            data.append('leadTimeDays', formData.leadTimeDays);

            const colorsArray = formData.colors
                .split(',')
                .map((c) => c.trim())
                .filter(Boolean);
            data.append('colors', JSON.stringify(colorsArray));
            data.append('sizes', JSON.stringify(normalizedSizes));
            data.append('addons', JSON.stringify(normalizedAddons));

            // Append all images in order (index 0 = Cover Image)
            selectedImages.forEach((item) => {
                data.append('images', item.file);
            });

            try {
                await dispatch(createProduct(data)).unwrap();
                toast.success(
                    `Masterpiece added to Vault with ${selectedImages.length} ${
                        selectedImages.length === 1 ? 'photo' : 'photos'
                    }! 💎`
                );
                navigate('/admin/products');
            } catch (error) {
                toast.error(error || 'Failed to forge artifact');
            }
        }
    };

    const isSubmitting = isEditMode ? isUpdating : loading;
    const existingEditImages = Array.isArray(editProduct?.images) ? editProduct.images : [];

    return (
        <div className="max-w-5xl mx-auto py-10 px-4">
            <div className="mb-10 flex items-center justify-between">
                <div>
                    <h2 className="text-3xl font-black text-white tracking-tight">
                        {isEditMode ? 'Update Masterpiece' : 'The Forge'}
                    </h2>
                    <p className="text-sm font-bold text-[#D4AF37] uppercase tracking-widest mt-2">
                        {isEditMode ? 'Modify Artifact Details' : 'Create New Artifact'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => navigate('/admin/products')}
                    className="text-gray-500 hover:text-white uppercase text-[10px] font-black tracking-widest transition-colors cursor-pointer"
                >
                    &larr; Back to Vault
                </button>
            </div>

            <form
                onSubmit={handleSubmit}
                className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-8 sm:p-12 shadow-2xl space-y-10"
            >
                {/* SECTION 1: BASIC INFO */}
                <div>
                    <h3 className="text-xs font-black text-[#D4AF37] uppercase tracking-widest mb-6 border-b border-white/10 pb-2">
                        Basic Details
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Artifact Name
                            </label>
                            <input
                                type="text"
                                name="name"
                                value={formData.name}
                                onChange={handleChange}
                                required
                                maxLength={160}
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white focus:border-[#D4AF37]/50 font-bold outline-none"
                                placeholder="Ocean Wave Clock"
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Vault Category
                            </label>
                            <select
                                name="category"
                                value={formData.category}
                                onChange={handleChange}
                                required
                                disabled={categoriesLoading || categories.length === 0}
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white focus:border-[#D4AF37]/50 font-bold cursor-pointer outline-none disabled:opacity-50"
                            >
                                {categoriesLoading ? (
                                    <option value="">Loading categories...</option>
                                ) : categories.length === 0 ? (
                                    <option value="">No active categories found</option>
                                ) : (
                                    categories.map((cat) => (
                                        <option key={cat._id} value={cat._id}>
                                            {cat.name}
                                        </option>
                                    ))
                                )}
                            </select>
                        </div>
                    </div>
                </div>

                {/* SECTION 2: PRICING & INVENTORY */}
                <div>
                    <h3 className="text-xs font-black text-[#D4AF37] uppercase tracking-widest mb-6 border-b border-white/10 pb-2">
                        Pricing &amp; Inventory
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Base Price (₹)
                            </label>
                            <input
                                type="number"
                                name="basePrice"
                                min="1"
                                value={formData.basePrice}
                                onChange={handleChange}
                                required
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-[#D4AF37] font-black text-lg outline-none"
                                placeholder="3500"
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Discount Price (₹)
                            </label>
                            <input
                                type="number"
                                name="discountPrice"
                                min="0"
                                value={formData.discountPrice}
                                onChange={handleChange}
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold outline-none"
                                placeholder="2999"
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Initial Stock
                            </label>
                            <input
                                type="number"
                                name="stock"
                                min="0"
                                value={formData.stock}
                                onChange={handleChange}
                                required
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold outline-none"
                                placeholder="5"
                            />
                        </div>
                    </div>
                </div>

                {/* SECTION 3: ATTRIBUTES & TIMELINES */}
                <div>
                    <h3 className="text-xs font-black text-[#D4AF37] uppercase tracking-widest mb-6 border-b border-white/10 pb-2">
                        Attributes &amp; Time
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Available Colors (Comma Separated)
                            </label>
                            <input
                                type="text"
                                name="colors"
                                value={formData.colors}
                                onChange={handleChange}
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold outline-none focus:border-[#D4AF37]/50"
                                placeholder="Ocean Blue, Emerald Green, Obsidian"
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                Lead Time (Days to craft)
                            </label>
                            <input
                                type="number"
                                name="leadTimeDays"
                                min="1"
                                max="30"
                                value={formData.leadTimeDays}
                                onChange={handleChange}
                                required
                                className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold outline-none focus:border-[#D4AF37]/50"
                                placeholder="7"
                            />
                        </div>
                    </div>
                </div>

                {/* SECTION 4: DYNAMIC SIZES */}
                <div>
                    <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-2">
                        <h3 className="text-xs font-black text-[#D4AF37] uppercase tracking-widest">
                            Variant Sizes
                        </h3>
                        <button
                            type="button"
                            onClick={addSize}
                            className="text-[10px] text-black bg-[#D4AF37] px-3 py-1 font-black uppercase rounded-sm hover:bg-[#FCF6BA] cursor-pointer"
                        >
                            + Add Size
                        </button>
                    </div>
                    {sizes.map((size, index) => (
                        <div key={index} className="flex gap-4 mb-4">
                            <input
                                type="text"
                                value={size.sizeLabel}
                                onChange={(e) =>
                                    handleSizeChange(index, 'sizeLabel', e.target.value)
                                }
                                className="w-1/2 bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold outline-none"
                                placeholder="e.g. 14 Inches"
                                required
                            />
                            <input
                                type="number"
                                min="0"
                                value={size.priceModifier}
                                onChange={(e) =>
                                    handleSizeChange(index, 'priceModifier', e.target.value)
                                }
                                className="w-1/3 bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-[#D4AF37] font-bold outline-none"
                                placeholder="Extra Price (+0)"
                                required
                            />
                            {index > 0 && (
                                <button
                                    type="button"
                                    onClick={() => removeSize(index)}
                                    className="w-1/6 bg-red-900/40 text-red-500 rounded-sm text-xl font-bold hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
                                >
                                    ✕
                                </button>
                            )}
                        </div>
                    ))}
                </div>

                {/* SECTION 5: DYNAMIC ADDONS */}
                <div>
                    <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-2">
                        <h3 className="text-xs font-black text-[#D4AF37] uppercase tracking-widest">
                            Premium Addons
                        </h3>
                        <button
                            type="button"
                            onClick={addAddon}
                            className="text-[10px] text-black bg-[#D4AF37] px-3 py-1 font-black uppercase rounded-sm hover:bg-[#FCF6BA] cursor-pointer"
                        >
                            + Add Addon
                        </button>
                    </div>
                    {addons.length === 0 && (
                        <p className="text-xs text-gray-600 font-bold">No addons applied.</p>
                    )}
                    {addons.map((addon, index) => (
                        <div key={index} className="flex gap-4 mb-4">
                            <input
                                type="text"
                                value={addon.addonName}
                                onChange={(e) =>
                                    handleAddonChange(index, 'addonName', e.target.value)
                                }
                                className="w-1/2 bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold outline-none"
                                placeholder="e.g. Gold Hands"
                                required
                            />
                            <input
                                type="number"
                                min="0"
                                value={addon.extraPrice}
                                onChange={(e) =>
                                    handleAddonChange(index, 'extraPrice', e.target.value)
                                }
                                className="w-1/3 bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-[#D4AF37] font-bold outline-none"
                                placeholder="Extra Price (+300)"
                                required
                            />
                            <button
                                type="button"
                                onClick={() => removeAddon(index)}
                                className="w-1/6 bg-red-900/40 text-red-500 rounded-sm text-xl font-bold hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>
                    ))}
                </div>

                {/* SECTION 6: DESCRIPTION & MULTI-IMAGE GALLERY */}
                <div className="space-y-8">
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                            Artifact Story
                        </label>
                        <textarea
                            name="description"
                            value={formData.description}
                            onChange={handleChange}
                            required
                            rows="4"
                            className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-medium resize-none outline-none focus:border-[#D4AF37]/50"
                            placeholder="Premium handcrafted ocean resin..."
                        />
                    </div>

                    {isEditMode ? (
                        existingEditImages.length > 0 && (
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                    Current Vault Gallery ({existingEditImages.length})
                                </label>
                                <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                                    {existingEditImages.map((url, idx) => (
                                        <div
                                            key={`${url}-${idx}`}
                                            className="relative aspect-square rounded-lg overflow-hidden border border-white/10 bg-[#050505]"
                                        >
                                            <img
                                                src={url}
                                                alt={`Artifact ${idx + 1}`}
                                                className="w-full h-full object-cover"
                                            />
                                            {idx === 0 && (
                                                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#D4AF37] text-black text-[8px] font-black uppercase tracking-wider">
                                                    Cover
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )
                    ) : (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                                    High-Res Artifact Gallery ({selectedImages.length}/{MAX_IMAGES})
                                </label>
                                <span className="text-[10px] font-bold text-gray-500">
                                    1st image = Cover • JPG / PNG / WEBP (Max {MAX_IMAGE_SIZE_MB}MB each)
                                </span>
                            </div>

                            {selectedImages.length < MAX_IMAGES && (
                                <div className="relative w-full bg-[#050505] border border-dashed border-white/20 rounded-sm px-4 py-8 text-center hover:border-[#D4AF37]/50 transition-colors cursor-pointer group">
                                    <input
                                        type="file"
                                        multiple
                                        onChange={handleImagesChange}
                                        accept="image/jpeg,image/png,image/webp"
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                    />
                                    <div className="text-gray-500 group-hover:text-[#D4AF37] transition-colors">
                                        <span className="text-2xl block mb-2">📸</span>
                                        <span className="text-xs font-bold uppercase tracking-widest block">
                                            {selectedImages.length > 0
                                                ? `Add more photos (${MAX_IMAGES - selectedImages.length} slots left)`
                                                : `Select 1 to ${MAX_IMAGES} high-res images to forge`}
                                        </span>
                                    </div>
                                </div>
                            )}

                            {selectedImages.length > 0 && (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                                    {selectedImages.map((item, idx) => (
                                        <div
                                            key={item.id}
                                            className={`relative aspect-square rounded-lg overflow-hidden border bg-[#050505] group ${
                                                idx === 0
                                                    ? 'border-[#D4AF37] shadow-[0_0_14px_rgba(212,175,55,0.2)]'
                                                    : 'border-white/15'
                                            }`}
                                        >
                                            <img
                                                src={item.previewUrl}
                                                alt={`Preview ${idx + 1}`}
                                                className="w-full h-full object-cover"
                                            />

                                            {idx === 0 ? (
                                                <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded bg-[#D4AF37] text-black text-[9px] font-black uppercase tracking-wider">
                                                    Cover
                                                </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleSetCoverImage(idx)}
                                                    className="absolute bottom-1.5 left-1.5 right-1.5 py-1 rounded bg-black/80 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-black text-[9px] font-black uppercase tracking-wider border border-[#D4AF37]/40 transition-colors cursor-pointer"
                                                >
                                                    Set Cover
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => handleRemoveImage(item.id)}
                                                title="Remove photo"
                                                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/80 hover:bg-red-600 text-white text-[10px] font-black flex items-center justify-center transition-colors cursor-pointer"
                                            >
                                                ✕
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-5 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black uppercase tracking-[0.2em] text-sm rounded-sm hover:shadow-[0_0_30px_rgba(212,175,55,0.4)] transition-all disabled:opacity-50 mt-10 cursor-pointer"
                >
                    {isSubmitting
                        ? isEditMode
                            ? 'Updating Vault...'
                            : 'Forging Artifact...'
                        : isEditMode
                          ? 'Update Details'
                          : 'Launch Masterpiece'}
                </button>
            </form>
        </div>
    );
};

export default AdminProductForm;