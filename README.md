# Relay — Real-Time Notification & Messaging System

Real-time team channels, direct messages, presence tracking, typing indicators, read receipts, and `@mention` / `@all` alerts powered by Python FastAPI WebSockets and React.

## Run Locally

### 1. Backend (Python + FastAPI WebSockets)
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (React + Vite)
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173** in **two browser tabs** and sign in with two demo accounts to see live WebSocket chat, typing dots, online status, and `@mention` notifications:
- `riya@relay.dev` / `relay123`
- `karan@relay.dev` / `relay123`
- `aman@relay.dev` / `relay123`

## Tests
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
