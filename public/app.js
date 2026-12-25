const API = "/api";
let posts = [];
let adminPosts = [];
let notifications = [];

const $ = id => document.getElementById(id);

async function api(url, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    const response = await fetch(API + url, {
        ...options,
        headers,
        credentials: "same-origin"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "요청을 처리하지 못했습니다.");
    return data;
}

function showPage(page) {
    ["homePage", "writePage", "detailPage", "adminLoginPage", "adminPage"].forEach(id => $(id).classList.add("hidden"));
    $(page).classList.remove("hidden");
    $("addBtn").classList.toggle("hidden", page !== "homePage");
    $("notificationBox").classList.add("hidden");
}

function statusLabel(status) {
    if (status === "approved") return ["✓ 승인", "approved"];
    if (status === "rejected") return ["✕ 미승인", "rejected"];
    return ["● 관리자 검토 대기중", "pending"];
}

function createPostCard(post, clickable = true) {
    const card = document.createElement("article");
    card.className = "post";
    if (clickable) card.addEventListener("click", () => showDetail(post._id));

    const title = document.createElement("h3");
    title.textContent = post.title;

    const content = document.createElement("div");
    content.className = "post-content";
    content.textContent = post.content;

    const [label, className] = statusLabel(post.status);
    const status = document.createElement("span");
    status.className = `status ${className}`;
    status.textContent = label;

    card.append(title, content, status);
    return card;
}

async function loadMyPosts() {
    try {
        posts = await api("/posts/my");
    } catch (error) {
        if (error.message.includes("로그인")) posts = [];
        else throw error;
    }

    const list = $("postList");
    list.replaceChildren();

    if (!posts.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = "작성한 게시글이 없습니다.";
        list.append(empty);
        return;
    }

    posts.forEach(post => list.append(createPostCard(post)));
}

function openWrite() {
    showPage("writePage");
    $("title").value = "";
    $("content").value = "";
    $("title").focus();
}

async function submitPost() {
    const title = $("title").value.trim();
    const content = $("content").value.trim();

    if (!title || !content) {
        alert("제목과 내용을 모두 입력해주세요.");
        return;
    }

    try {
        await api("/posts", {
            method: "POST",
            body: JSON.stringify({ title, content })
        });
        $("title").value = "";
        $("content").value = "";
        await loadMyPosts();
        await loadNotifications();
        showPage("homePage");
        alert("게시물이 등록되었습니다. 관리자 검토를 기다려주세요.");
    } catch (error) {
        alert(error.message);
    }
}

function showDetail(id) {
    const post = posts.find(item => item._id === id);
    if (!post) return;

    const detail = $("detailPost");
    detail.replaceChildren(createPostCard(post, false));

    if (post.comments && post.comments.length) {
        const area = document.createElement("div");
        area.className = "comment-area";
        const heading = document.createElement("div");
        heading.className = "comment-title";
        heading.textContent = "관리자 댓글";
        area.append(heading);

        post.comments.forEach(item => {
            const comment = document.createElement("div");
            comment.className = "comment";
            comment.textContent = item.content;
            area.append(comment);
        });
        detail.append(area);
    }

    showPage("detailPage");
}

async function openAdminLogin() {
    $("adminPassword").value = "";
    showPage("adminLoginPage");
    $("adminPassword").focus();
}

async function adminLogin() {
    const password = $("adminPassword").value;
    if (!password) {
        alert("관리자 비밀번호를 입력해주세요.");
        return;
    }

    try {
        await api("/admin/login", {
            method: "POST",
            body: JSON.stringify({ password })
        });
        $("adminPassword").value = "";
        await loadAdminPosts();
        showPage("adminPage");
    } catch (error) {
        alert(error.message);
    }
}

async function adminLogout() {
    try {
        await api("/admin/logout", { method: "POST", body: "{}" });
    } catch {}
    await goHome();
}

async function loadAdminPosts() {
    const status = $("statusFilter").value;
    adminPosts = await api(`/posts/admin?status=${encodeURIComponent(status)}`);
    const list = $("adminPostList");
    list.replaceChildren();

    if (!adminPosts.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = "해당 게시물이 없습니다.";
        list.append(empty);
        return;
    }

    adminPosts.forEach(post => {
        const card = document.createElement("article");
        card.className = "post admin-card";

        const title = document.createElement("h3");
        title.textContent = post.title;

        const author = document.createElement("div");
        author.className = "post-content";
        author.textContent = post.author;

        const content = document.createElement("div");
        content.className = "post-content";
        content.textContent = post.content;

        const [label, className] = statusLabel(post.status);
        const status = document.createElement("span");
        status.className = `status ${className}`;
        status.textContent = label;

        const actions = document.createElement("div");
        actions.className = "admin-actions";

        const approve = document.createElement("button");
        approve.className = "approve-btn";
        approve.textContent = "✓";
        approve.title = "승인";
        approve.addEventListener("click", () => changeStatus(post._id, "approved"));

        const reject = document.createElement("button");
        reject.className = "reject-btn";
        reject.textContent = "✕";
        reject.title = "미승인";
        reject.addEventListener("click", () => changeStatus(post._id, "rejected"));

        actions.append(approve, reject);

        const commentArea = document.createElement("div");
        commentArea.className = "comment-area";

        const commentTitle = document.createElement("div");
        commentTitle.className = "comment-title";
        commentTitle.textContent = "관리자 댓글";
        commentArea.append(commentTitle);

        (post.comments || []).forEach(item => {
            const comment = document.createElement("div");
            comment.className = "comment";
            comment.textContent = item.content;
            commentArea.append(comment);
        });

        const input = document.createElement("textarea");
        input.className = "comment-input";
        input.rows = 2;
        input.maxLength = 2000;
        input.placeholder = "관리자 댓글을 입력하세요";

        const send = document.createElement("button");
        send.className = "comment-submit";
        send.textContent = "댓글 등록";
        send.addEventListener("click", () => addComment(post._id, input.value));

        commentArea.append(input, send);
        card.append(title, author, content, status, actions, commentArea);
        list.append(card);
    });
}

async function changeStatus(id, status) {
    try {
        await api(`/posts/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
        });
        await loadAdminPosts();
        alert(status === "approved" ? "게시물을 승인했습니다." : "게시물을 미승인 처리했습니다.");
    } catch (error) {
        alert(error.message);
    }
}

async function addComment(id, content) {
    if (!content.trim()) {
        alert("댓글을 입력해주세요.");
        return;
    }
    try {
        await api(`/posts/${id}/comments`, {
            method: "POST",
            body: JSON.stringify({ content })
        });
        await loadAdminPosts();
        alert("댓글을 등록했습니다.");
    } catch (error) {
        alert(error.message);
    }
}

async function loadNotifications() {
    try {
        notifications = await api("/notifications");
        renderNotifications();
    } catch (error) {
        if (!error.message.includes("로그인")) console.error(error);
        notifications = [];
        renderNotifications();
    }
}

function renderNotifications() {
    const list = $("notificationList");
    list.replaceChildren();

    const unread = notifications.filter(item => !item.read).length;
    $("notificationCount").textContent = unread ? unread : "";

    if (!notifications.length) {
        const empty = document.createElement("div");
        empty.className = "notification-empty";
        empty.textContent = "새로운 알림이 없습니다.";
        list.append(empty);
        return;
    }

    notifications.forEach(item => {
        const row = document.createElement("div");
        row.className = `notification-item ${item.read ? "" : "unread"}`;
        row.textContent = item.message;
        list.append(row);
    });
}

async function toggleNotifications() {
    $("notificationBox").classList.toggle("hidden");
    if (!$("notificationBox").classList.contains("hidden")) {
        try {
            await api("/notifications/read", { method: "PATCH", body: "{}" });
            await loadNotifications();
        } catch (error) {
            console.error(error);
        }
    }
}

async function goHome() {
    try {
        await loadMyPosts();
        await loadNotifications();
        showPage("homePage");
    } catch (error) {
        alert(error.message);
    }
}

$("addBtn").addEventListener("click", openWrite);
$("submitButton").addEventListener("click", submitPost);
$("notificationButton").addEventListener("click", toggleNotifications);
$("adminLoginOpen").addEventListener("click", openAdminLogin);
$("adminLoginButton").addEventListener("click", adminLogin);
$("adminPassword").addEventListener("keydown", event => {
    if (event.key === "Enter") adminLogin();
});
$("adminLogoutButton").addEventListener("click", adminLogout);
$("statusFilter").addEventListener("change", loadAdminPosts);
document.querySelectorAll("[data-home]").forEach(button => button.addEventListener("click", goHome));

document.addEventListener("click", event => {
    if (!event.target.closest(".nav-right")) $("notificationBox").classList.add("hidden");
});

async function init() {
    try {
        await loadMyPosts();
        await loadNotifications();
        showPage("homePage");
        setInterval(loadNotifications, 20000);
    } catch (error) {
        console.error(error);
        $("postList").textContent = "서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.";
    }
}

init();