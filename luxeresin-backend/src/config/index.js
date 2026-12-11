import dotenv from 'dotenv';
dotenv.config();


export const {
    APP_PORT,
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
