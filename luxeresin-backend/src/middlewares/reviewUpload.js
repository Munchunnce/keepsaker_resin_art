import multer from 'multer';
import path from 'path';
import fs from 'fs';

const uploadDir = path.join(process.cwd(), 'uploads', 'reviews');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `rev_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    }
});

const allowedImageTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const allowedVideoTypes = ['video/mp4', 'video/webm', 'video/quicktime'];

const fileFilter = (req, file, cb) => {
    if (file.fieldname === 'images') {
        if (allowedImageTypes.includes(file.mimetype)) return cb(null, true);
        return cb(new Error('Only JPG, PNG, and WEBP images are allowed!'));
    }

    if (file.fieldname === 'video') {
        if (allowedVideoTypes.includes(file.mimetype)) return cb(null, true);
        return cb(new Error('Only MP4, WEBM, or MOV videos are allowed!'));
    }

    return cb(new Error('Invalid upload field!'));
};

const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 15 * 1024 * 1024 // Hard cap 15 MB (Image ka 5 MB check controller mein hoga)
    }
});

export const uploadReviewMedia = upload.fields([
    { name: 'images', maxCount: 3 },
    { name: 'video', maxCount: 1 }
]);