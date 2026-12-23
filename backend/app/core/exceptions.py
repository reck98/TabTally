from fastapi import HTTPException, status


class AppError(HTTPException):
    def __init__(self, status_code: int, message: str, code: str = "error"):
        self.code = code
        super().__init__(status_code=status_code, detail={"code": code, "message": message})


class BadRequestError(AppError):
    def __init__(self, message: str = "Invalid request", code: str = "bad_request"):
        super().__init__(status.HTTP_400_BAD_REQUEST, message, code)


class UnauthorizedError(AppError):
    def __init__(self, message: str = "Authentication required", code: str = "unauthorized"):
        super().__init__(status.HTTP_401_UNAUTHORIZED, message, code)


class ForbiddenError(AppError):
    def __init__(self, message: str = "Access denied", code: str = "forbidden"):
        super().__init__(status.HTTP_403_FORBIDDEN, message, code)


class NotFoundError(AppError):
    def __init__(self, message: str = "Resource not found", code: str = "not_found"):
        super().__init__(status.HTTP_404_NOT_FOUND, message, code)


class ConflictError(AppError):
    def __init__(self, message: str = "Resource already exists", code: str = "conflict"):
        super().__init__(status.HTTP_409_CONFLICT, message, code)


class TooManyRequestsError(AppError):
    def __init__(self, message: str = "Too many requests. Please wait before trying again.", code: str = "rate_limited"):
        super().__init__(status.HTTP_429_TOO_MANY_REQUESTS, message, code)
