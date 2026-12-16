# ExamNotes (full project)

## Chalane ke steps
1. Is folder ko VS Code me kholo, terminal me: `npm install`
2. `.env.example` ki copy banao aur naam rakho `.env`. Usme MONGO_URI, JWT_SECRET, ADMIN_EMAIL aur Razorpay TEST keys bharo.
3. `npm start` chalao. Terminal me "MongoDB connected" aana chahiye.
4. Browser me http://localhost:5000 kholo. PEHLE ADMIN_EMAIL wale email se Sign up karo (wahi admin banega).
5. http://localhost:5000/admin.html par login karo, PDF ko `private` folder me rakho, aur "Notes aur prices" se unit add karke Live karo.
6. Doosre email se student account banao, note cart me daalo, Razorpay test payment karo, phir My library se download karo.

## Files
- server.js: backend (MongoDB, JWT login, Razorpay order + verify, admin routes)
- public/index.html: student website, public/admin.html: admin panel
- private/: yahan apne PDF rakho (seedhe public nahi hote, sirf kharidne wale download kar sakte hain)

Abhi nahi hai: Razorpay webhook, password reset, PDF upload box (PDF folder me haath se rakhni hai).
