const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const path = require("path");
require("dotenv").config();

const app = express();
const isProduction = process.env.NODE_ENV === "production";
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI;
const JWT_SECRET = process.env.JWT_SECRET;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

app.set("trust proxy", 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));

app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());

app.use(express.static(path.join(__dirname, "public")));

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 180,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

const postLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "게시물 작성 횟수를 초과했습니다. 잠시 후 다시 시도해주세요." }
});

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "관리자 로그인 시도가 너무 많습니다. 잠시 후 다시 시도해주세요." }
});

app.use("/api", generalLimiter);

const postSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 150, trim: true },
  content: { type: String, required: true, maxlength: 10000 },
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: "Account", required: true, index: true },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
  comments: [{
    content: { type: String, required: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now }
});

const accountSchema = new mongoose.Schema({
  createdAt: { type: Date, default: Date.now }
});

const notificationSchema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: "Account", required: true, index: true },
  message: { type: String, required: true, maxlength: 500 },
  postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post" },
  read: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const Post = mongoose.model("Post", postSchema);
const Account = mongoose.model("Account", accountSchema);
const Notification = mongoose.model("Notification", notificationSchema);

const USER_COOKIE = "school_account";
const ADMIN_COOKIE = "school_admin";

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "strict",
    path: "/",
    maxAge
  };
}

function signSession(payload, expiresIn) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn });
}

function verifyCookie(cookieName, role) {
  return (req, res, next) => {
    try {
      const token = req.cookies[cookieName];

      if (!token) {
        return res.status(401).json({ error: "로그인이 필요합니다." });
      }

      const decoded = jwt.verify(token, JWT_SECRET);

      if (role && decoded.role !== role) {
        return res.status(403).json({ error: "접근 권한이 없습니다." });
      }

      req.auth = decoded;
      next();
    } catch {
      res.clearCookie(cookieName, cookieOptions(0));
      return res.status(401).json({ error: "인증이 만료되었거나 유효하지 않습니다." });
    }
  };
}

const requireUser = verifyCookie(USER_COOKIE);
const requireAdmin = verifyCookie(ADMIN_COOKIE, "admin");

function checkOrigin(req, res, next) {
  const origin = req.get("origin");

  if (!origin) return next();

  try {
    const parsed = new URL(origin);

    if (parsed.host !== req.get("host")) {
      return res.status(403).json({ error: "요청 출처를 확인할 수 없습니다." });
    }

    next();
  } catch {
    res.status(403).json({ error: "잘못된 요청 출처입니다." });
  }
}

app.use("/api", checkOrigin);

app.get("/api/session", async (req, res) => {
  try {
    const token = req.cookies[USER_COOKIE];

    if (!token) return res.json({ loggedIn: false });

    const decoded = jwt.verify(token, JWT_SECRET);
    const account = await Account.findById(decoded.accountId).select("_id").lean();

    if (!account) {
      res.clearCookie(USER_COOKIE, cookieOptions(0));
      return res.json({ loggedIn: false });
    }

    res.json({ loggedIn: true });
  } catch {
    res.clearCookie(USER_COOKIE, cookieOptions(0));
    res.json({ loggedIn: false });
  }
});

app.post("/api/admin/login", adminLimiter, async (req, res) => {
  const password = req.body && req.body.password;

  if (
    typeof password !== "string" ||
    password.length > 200 ||
    password !== ADMIN_PASSWORD
  ) {
    return res.status(401).json({ error: "관리자 비밀번호가 올바르지 않습니다." });
  }

  const token = signSession({ role: "admin" }, "2h");

  res.cookie(
    ADMIN_COOKIE,
    token,
    cookieOptions(2 * 60 * 60 * 1000)
  );

  res.json({ success: true });
});

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  res.clearCookie(ADMIN_COOKIE, cookieOptions(0));
  res.json({ success: true });
});

app.post("/api/posts", postLimiter, async (req, res) => {
  try {
    const { title, content } = req.body || {};

    if (
      typeof title !== "string" ||
      typeof content !== "string" ||
      !title.trim() ||
      !content.trim()
    ) {
      return res.status(400).json({ error: "제목과 내용을 입력해주세요." });
    }

    if (title.length > 150 || content.length > 10000) {
      return res.status(400).json({
        error: "제목은 150자, 내용은 10,000자까지 입력할 수 있습니다."
      });
    }

    let account;

    try {
      const token = req.cookies[USER_COOKIE];

      if (token) {
        const decoded = jwt.verify(token, JWT_SECRET);
        account = await Account.findById(decoded.accountId);
      }
    } catch {}

    if (!account) {
      account = await Account.create({});

      const token = signSession(
        { accountId: account._id.toString() },
        "30d"
      );

      res.cookie(
        USER_COOKIE,
        token,
        cookieOptions(30 * 24 * 60 * 60 * 1000)
      );
    }

    const post = await Post.create({
      title: title.trim(),
      content: content.trim(),
      accountId: account._id
    });

    res.status(201).json({
      success: true,
      post: {
        _id: post._id,
        title: post.title,
        content: post.content,
        status: post.status,
        comments: post.comments,
        createdAt: post.createdAt
      }
    });
  } catch (error) {
    console.error("Post creation error:", error.message);
    res.status(500).json({ error: "게시물을 저장하지 못했습니다." });
  }
});

app.get("/api/posts/my", requireUser, async (req, res) => {
  try {
    const posts = await Post.find({
      accountId: req.auth.accountId
    })
      .sort({ createdAt: -1 })
      .select("title content status comments createdAt")
      .lean();

    res.json(posts);
  } catch {
    res.status(500).json({ error: "게시물을 불러오지 못했습니다." });
  }
});

app.get("/api/posts/admin", requireAdmin, async (req, res) => {
  try {
    const allowed = ["pending", "approved", "rejected"];

    const filter = allowed.includes(req.query.status)
      ? { status: req.query.status }
      : {};

    const posts = await Post.find(filter)
      .sort({ createdAt: -1 })
      .populate("accountId", "_id")
      .lean();

    res.json(posts.map(post => ({
      ...post,
      author: `사용자-${String(post.accountId?._id || "").slice(-6)}`
    })));
  } catch {
    res.status(500).json({ error: "게시물을 불러오지 못했습니다." });
  }
});

app.patch("/api/posts/:id/status", requireAdmin, async (req, res) => {
  try {
    const { status } = req.body || {};

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ error: "올바르지 않은 상태입니다." });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "게시물 ID가 올바르지 않습니다." });
    }

    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ error: "게시물을 찾을 수 없습니다." });
    }

    if (post.status !== status) {
      post.status = status;
      await post.save();

      await Notification.create({
        accountId: post.accountId,
        postId: post._id,
        message: status === "approved"
          ? `내 게시물 "${post.title}"이(가) 승인되었습니다.`
          : `내 게시물 "${post.title}"이(가) 미승인되었습니다.`
      });
    }

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "상태를 변경하지 못했습니다." });
  }
});

app.post("/api/posts/:id/comments", requireAdmin, async (req, res) => {
  try {
    const { content } = req.body || {};

    if (
      typeof content !== "string" ||
      !content.trim() ||
      content.length > 2000
    ) {
      return res.status(400).json({
        error: "댓글은 1~2,000자로 입력해주세요."
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "게시물 ID가 올바르지 않습니다." });
    }

    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ error: "게시물을 찾을 수 없습니다." });
    }

    post.comments.push({ content: content.trim() });
    await post.save();

    await Notification.create({
      accountId: post.accountId,
      postId: post._id,
      message: `내 게시물 "${post.title}"에 관리자 댓글이 등록되었습니다.`
    });

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "댓글을 등록하지 못했습니다." });
  }
});

app.get("/api/notifications", requireUser, async (req, res) => {
  try {
    const notifications = await Notification.find({
      accountId: req.auth.accountId
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json(notifications);
  } catch {
    res.status(500).json({ error: "알림을 불러오지 못했습니다." });
  }
});

app.patch("/api/notifications/read", requireUser, async (req, res) => {
  try {
    await Notification.updateMany(
      {
        accountId: req.auth.accountId,
        read: false
      },
      { read: true }
    );

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: "알림을 읽음 처리하지 못했습니다." });
  }
});

app.use("/api", (req, res) => {
  res.status(404).json({ error: "요청한 API를 찾을 수 없습니다." });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

async function start() {
  if (
    !MONGO_URI ||
    !JWT_SECRET ||
    JWT_SECRET.length < 32 ||
    !ADMIN_PASSWORD ||
    ADMIN_PASSWORD.length < 16
  ) {
    console.error(
      "환경변수 확인: MONGO_URI 필요, JWT_SECRET은 32자 이상, ADMIN_PASSWORD는 16자 이상이어야 합니다."
    );

    process.exit(1);
  }

  try {
    await mongoose.connect(MONGO_URI);

    console.log("MongoDB connected");

    app.listen(PORT, () => {
      console.log(`Server listening on ${PORT}`);
    });
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  }
}

start();