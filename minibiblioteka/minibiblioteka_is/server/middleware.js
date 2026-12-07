import jwt from "jsonwebtoken";
import { db } from "./db.js";

export const authenticate = (req, res, next) => {
  const token = req.cookies?.token;

  if (!token) {
    return res.status(401).json({ error: "Требуется авторизация" });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const account = db.prepare(`
      SELECT u.id, u.token_version, r.name AS role
      FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.id = ?
    `).get(payload.id);

    if (!account || account.token_version !== payload.token_version || account.role !== payload.role) {
      return res.status(401).json({ error: "Сессия отозвана. Войдите снова." });
    }

    req.user = payload;
    next();
  } catch (err) {
    const message =
      err.name === "TokenExpiredError"
        ? "Сессия истекла. Войдите снова."
        : "Недействительный токен";

    return res.status(401).json({ error: message });
  }
};

export const requireAdmin = (req, res, next) => {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "Недостаточно прав" });
  }

  next();
};