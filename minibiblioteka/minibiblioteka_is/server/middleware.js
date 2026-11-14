import jwt from "jsonwebtoken";

// Проверка авторизации пользователя по JWT-токену
export function authenticate(req, res, next) {
  // Ищем токен либо в cookies, либо в заголовке Authorization
  const token = req.cookies?.token || (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Требуется авторизация" });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Сессия истекла. Войдите снова." });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Недостаточно прав" });
  next();
}
