class CustomErrorHandler extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
        this.message = message;
    }

    static alreadyExists(message) {
        return new CustomErrorHandler(409, message);
    }

    static wrongCredentials(message = 'Username or password is wrong') {
        return new CustomErrorHandler(401, message);
    }

    // Sirf JWT / session auth failure ke liye (axios refresh trigger karta hai)
    static unAuthorized(message = 'Unauthorized') {
        return new CustomErrorHandler(401, message);
    }

    // Business-level blocks (Wrong PIN, Frozen Wallet, Ownership, Role) — axios retry nahi karega
    static forbidden(message = 'Forbidden') {
        return new CustomErrorHandler(403, message);
    }

    static notFound(message = 'Not Found') {
        return new CustomErrorHandler(404, message);
    }

    static internal(message = 'Internal Server Error') {
        return new CustomErrorHandler(500, message);
    }

    static badRequest(message = 'Bad Request') {
        return new CustomErrorHandler(400, message);
    }
}

export default CustomErrorHandler;