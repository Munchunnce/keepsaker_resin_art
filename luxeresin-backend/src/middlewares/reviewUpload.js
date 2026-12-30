import multer from 'multer';
import os from 'os';
import crypto from 'crypto';

const IMAGE_MIME_TO_EXT = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
};

const VIDEO_MIME_TO_EXT = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
};

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, os.tmpdir()),
    filename: (req, file, cb) => {
        const safeExt =
            file.fieldname === 'images'
                ? IMAGE_MIME_TO_EXT[file.mimetype] || '.jpg'
                : VIDEO_MIME_TO_EXT[file.mimetype] || '.mp4';
        const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
        cb(null, `rev_${uniqueSuffix}${safeExt}`);
    },
});

const fileFilter = (req, file, cb) => {
    if (file.fieldname === 'images') {
        if (Object.prototype.hasOwnProperty.call(IMAGE_MIME_TO_EXT, file.mimetype)) {
            return cb(null, true);
        }
        return cb(new Error('Only JPG, PNG, and WEBP images are allowed!'));
    }

    if (file.fieldname === 'video') {
        if (Object.prototype.hasOwnProperty.call(VIDEO_MIME_TO_EXT, file.mimetype)) {
            return cb(null, true);
        }
        return cb(new Error('Only MP4, WEBM, or MOV videos are allowed!'));
    }

    return cb(new Error('Invalid upload field!'));
};

const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 15 * 1024 * 1024, // Hard cap 15 MB (Image ka 5 MB check controller mein hoga)
        files: 4, // Hard cap: max 3 images + 1 video
    },
});

export const uploadReviewMedia = upload.fields([
    { name: 'images', maxCount: 3 },
    { name: 'video', maxCount: 1 },
]);