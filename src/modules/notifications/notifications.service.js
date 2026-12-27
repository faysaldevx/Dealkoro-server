import { Notification } from "./notification.model.js";

export const notify = (userId, { type, title, message, link }, session) =>
  Notification.create([{ userId, type, title, message, link }], { session });

export async function listNotifications(userId) {
  const [items, unread] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).limit(50).lean(),
    Notification.countDocuments({ userId, isRead: false }),
  ]);
  return { items, unread };
}

export const markRead = (userId, id) =>
  Notification.updateMany({ userId, isRead: false, ...(id ? { _id: id } : {}) }, { isRead: true });
