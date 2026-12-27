import dotenv from 'dotenv';
dotenv.config();

// Render par process.env.PORT milta hai, local par APP_PORT (5000)
export const APP_PORT = process.env.PORT || process.env.APP_PORT || 5000;

export const {
    NODE_ENV,
    DEBUG_MODE,
    MONGO_URI,
    JWT_SECRET,
    REFRESH_SECRET,
    CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET,
    ADMIN_EMAIL,
    SMTP_MAIL,
    SMTP_PASSWORD,
    CLIENT_URL,
} = process.env;
