# TeamFlow — frontend

Next.js 15 app, build tĩnh vào `out/` để Cloudflare Worker trong `../backend` phục vụ cùng API.
Xem hướng dẫn chạy, deploy và mô tả API ở [README gốc](../README.md).

```bash
npm install
npm run dev        # http://localhost:3000, gọi API ở http://localhost:8787/api/v1 (chạy `npm run dev` trong ../backend)
npm run typecheck && npm run lint && npm run build
```

Trên bản deploy, API cùng domain (`/api/v1`). Muốn trỏ chỗ khác: `NEXT_PUBLIC_API_BASE_URL`.
