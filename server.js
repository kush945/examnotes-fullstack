require("dotenv").config();
const express = require("express"), mongoose = require("mongoose"), jwt = require("jsonwebtoken"), bcrypt = require("bcryptjs");
const crypto = require("crypto"), path = require("path"), Razorpay = require("razorpay");
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const ref = (m) => ({ type: mongoose.Schema.Types.ObjectId, ref: m });
const User = mongoose.model("User", new mongoose.Schema({ email: { type: String, unique: true }, password: String, role: { type: String, default: "student" }, library: [ref("Note")] }, { timestamps: true }));
const Note = mongoose.model("Note", new mongoose.Schema({ subject: String, unit: String, price: Number, file: String, live: { type: Boolean, default: false } }));
const Order = mongoose.model("Order", new mongoose.Schema({ user: ref("User"), items: [ref("Note")], amount: Number, rzpOrderId: String, status: { type: String, default: "Pending" } }, { timestamps: true }));
const rzp = () => new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });

const w = (f) => (q, s, n) => f(q, s, n).catch((e) => s.status(500).json({ message: e.message }));
const sign = (u) => ({ token: jwt.sign({ id: u._id, role: u.role }, process.env.JWT_SECRET, { expiresIn: "7d" }), role: u.role });
const auth = (q, s, n) => {
  try { q.user = jwt.verify((q.headers.authorization || "").replace("Bearer ", ""), process.env.JWT_SECRET); n(); }
  catch (e) { s.status(401).json({ message: "Pehle login karo" }); }
};
const admin = (q, s, n) => auth(q, s, () => (q.user.role === "admin" ? n() : s.status(403).json({ message: "Sirf admin ke liye" })));

// ---- Login / Signup (JWT) ----
app.post("/api/auth/signup", w(async (q, s) => {
  const email = String(q.body.email || "").trim().toLowerCase(), pw = String(q.body.password || "");
  if (!email.includes("@") || pw.length < 6) return s.status(400).json({ message: "Sahi email aur kam se kam 6 akshar ka password daalo." });
  if (await User.findOne({ email })) return s.status(400).json({ message: "Ye email pehle se registered hai." });
  const role = email === (process.env.ADMIN_EMAIL || "").trim().toLowerCase() ? "admin" : "student";
  s.json(sign(await User.create({ email, password: await bcrypt.hash(pw, 10), role })));
}));
app.post("/api/auth/login", w(async (q, s) => {
  const u = await User.findOne({ email: String(q.body.email || "").trim().toLowerCase() });
  if (!u || !(await bcrypt.compare(String(q.body.password || ""), u.password))) return s.status(400).json({ message: "Email ya password galat hai." });
  s.json(sign(u));
}));

// ---- Students ----
app.get("/api/notes", w(async (q, s) => s.json(await Note.find({ live: true }).select("-file"))));
app.get("/api/library", auth, w(async (q, s) => s.json((await User.findById(q.user.id).populate("library", "subject unit")).library)));
app.get("/api/download/:id", auth, w(async (q, s) => {
  const u = await User.findById(q.user.id), n = await Note.findById(q.params.id);
  if (!n || !n.file || (q.user.role !== "admin" && !u.library.some((i) => i.equals(n._id)))) return s.status(403).json({ message: "Ye note aapne nahi kharida." });
  const f = path.join(__dirname, "private", path.basename(n.file));
  s.setHeader("Content-Type", "application/pdf");
  s.setHeader("Content-Disposition", "inline");
  s.setHeader("Cache-Control", "no-store");
  s.sendFile(f);
}));

// ---- Razorpay: order banao, phir verify karo ----
app.post("/api/pay/order", auth, w(async (q, s) => {
  const u = await User.findById(q.user.id);
  const notes = await Note.find({ _id: { $in: q.body.ids || [] }, live: true });
  const items = notes.filter((n) => !u.library.some((i) => i.equals(n._id)));
  if (!items.length) return s.status(400).json({ message: "Cart khali hai ya ye notes pehle se aapke paas hain." });
  const amount = items.reduce((a, n) => a + n.price, 0) * 100; // paise, price database se aata hai
  const o = await rzp().orders.create({ amount, currency: "INR" });
  await Order.create({ user: u._id, items: items.map((n) => n._id), amount, rzpOrderId: o.id });
  s.json({ orderId: o.id, amount, key: process.env.RAZORPAY_KEY_ID });
}));
app.post("/api/pay/verify", auth, w(async (q, s) => {
  const { razorpay_order_id: o, razorpay_payment_id: p, razorpay_signature: g } = q.body;
  const sig = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(o + "|" + p).digest("hex");
  if (sig !== g) return s.status(400).json({ message: "Payment verify nahi hua." });
  const ord = await Order.findOne({ rzpOrderId: o, user: q.user.id });
  if (!ord) return s.status(404).json({ message: "Order nahi mila." });
  if (ord.status !== "Paid") { ord.status = "Paid"; await ord.save(); await User.updateOne({ _id: q.user.id }, { $addToSet: { library: { $each: ord.items } } }); }
  s.json({ ok: true });
}));

// ---- Admin ----
app.get("/api/admin/notes", admin, w(async (q, s) => s.json(await Note.find().sort("-_id"))));
app.post("/api/notes", admin, w(async (q, s) => {
  const { subject, unit, price, file } = q.body;
  if (!subject || !unit || !(price > 0)) return s.status(400).json({ message: "Subject, unit aur price daalo." });
  s.json(await Note.create({ subject, unit, price: +price, file }));
}));
app.patch("/api/notes/:id/toggle", admin, w(async (q, s) => { const n = await Note.findById(q.params.id); n.live = !n.live; await n.save(); s.json(n); }));
app.get("/api/admin/orders", admin, w(async (q, s) => {
  const o = await Order.find().sort("-createdAt").limit(100).populate("user", "email").populate("items", "subject unit");
  s.json(o.map((x) => ({ id: String(x._id).slice(-5), email: x.user && x.user.email, items: x.items.map((i) => i.subject + ", " + i.unit).join(" | "), amount: x.amount / 100, status: x.status })));
}));
app.get("/api/admin/students", admin, w(async (q, s) => {
  const us = await User.find({ role: "student" }), os = await Order.find({ status: "Paid" });
  s.json(us.map((u) => { const m = os.filter((o) => o.user.equals(u._id)); return { email: u.email, orders: m.length, spent: m.reduce((a, o) => a + o.amount, 0) / 100 }; }));
}));

const PORT = process.env.PORT || 5000;
mongoose.connect(process.env.MONGO_URI)
  .then(() => app.listen(PORT, () => console.log("MongoDB connected. Website: http://localhost:" + PORT)))
  .catch((e) => console.error("MongoDB connect nahi hua:", e.message));
