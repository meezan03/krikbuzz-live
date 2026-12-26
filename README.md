# Krikbuzz Live

**A real-time cricket match centre built for AccioJob India AI Open Round 2.**

Krikbuzz Live is a full-stack cricket application that brings live match updates, ball-by-ball commentary, detailed scorecards, fan predictions, leaderboards, live chat and AI-powered match assistance into one responsive platform.

The application uses a persistent backend match simulator, WebSocket-based live updates and PostgreSQL storage to keep match information synchronized across connected clients.

## Features

### Live Match Centre

- Live cricket scores with runs, wickets, overs and run rate.
- Ball-by-ball match updates.
- Persistent match state across page refreshes and connected devices.
- Separate first- and second-innings scorecards.
- Batting and bowling statistics.
- Match result with winning team and victory margin.

### Real-Time Infrastructure

- WebSocket-based live match updates.
- Persistent ball sequence numbers.
- Reconnection and missed-event replay.
- Redis Pub/Sub for distributing events between backend instances.

### AI Commentary and Match Assistance

- Gemini-powered ball-by-ball commentary.
- Local commentary fallback when Gemini is unavailable or reaches its API quota.
- Commentary source identification:
  - `GEMINI AI`
  - `LOCAL COMMENTARY`
- Ask Krikbuzz match-assistance interface.

### Fan Engagement

- Fan and admin authentication.
- Over-based run predictions.
- Prediction restrictions for completed matches and duplicate predictions.
- Leaderboard.
- Match-based live chat.

### Notifications and Offline Support

- Browser push notifications for wickets.
- Progressive Web App support.
- Offline scorecard caching.
- Service worker and web app manifest.

## Technology Stack

| Layer              | Technologies                     |
| ------------------ | -------------------------------- |
| Frontend           | React, Vite, TypeScript          |
| Styling            | CSS                              |
| Backend            | Node.js, Express, TypeScript     |
| Database           | PostgreSQL                       |
| ORM                | Prisma                           |
| Authentication     | JWT, bcrypt                      |
| Real-time          | WebSocket (`ws`)                 |
| Event distribution | Redis Pub/Sub (`ioredis`)        |
| AI                 | Google Gemini API                |
| Push notifications | Web Push, VAPID                  |
| PWA                | Service Worker, Web App Manifest |
| Deployment         | Vercel, Render                   |
| Database hosting   | Neon PostgreSQL                  |
| Redis hosting      | Upstash Redis                    |

## Project Structure

```text
krikbuzz-live/
├── client/
│   ├── public/
│   │   ├── manifest.json
│   │   └── sw.js
│   └── src/
│       ├── App.tsx
│       ├── App.css
│       └── ...
│
├── server/
│   ├── prisma/
│   │   ├── migrations/
│   │   └── schema.prisma
│   └── src/
│       ├── routes/
│       ├── services/
│       ├── middleware/
│       └── index.ts
│
├── README.md
└── ARCHITECTURE.md
```

## Local Development Setup

### Prerequisites

- Node.js
- npm
- PostgreSQL
- Redis for real-time multi-instance event distribution
- Google Gemini API key for AI-generated commentary and assistance

### 1. Clone the repository

```bash
git clone https://github.com/meezan03/krikbuzz-live.git
cd krikbuzz-live
```

### 2. Configure the backend

```bash
cd server
npm install
```

Create a `.env` file using `.env.example` as a reference.

Configure the required database connection, JWT secret and other service credentials.

### 3. Configure the database

Apply the Prisma migrations:

```bash
npx prisma migrate dev
```

Generate the Prisma client if required:

```bash
npx prisma generate
```

### 4. Start the backend

```bash
npm run dev
```

The backend runs on port `5000` by default.

### 5. Start the frontend

Open another terminal:

```bash
cd client
npm install
npm run dev
```

Use the local frontend URL displayed by Vite.

## Production Deployment

The project uses:

- **Frontend:** Vercel
- **Backend:** Render
- **Database:** Neon PostgreSQL
- **Redis:** Upstash

Configure the production environment variables in the respective hosting dashboards. Use the backend `.env.example` as the reference for required configuration.

The frontend must point to the deployed backend API through `VITE_API_URL`.

The backend deployment applies Prisma migrations before starting the application.

## Security

- Passwords are hashed using bcrypt.
- JWT-based authentication.
- FAN and ADMIN role-based authorization.
- Protected administrative endpoints.
- Server-side authorization checks.
- Environment secrets are not committed to version control.
- Push notification subscriptions are stored in the database.

## API

The backend exposes REST APIs for:

- Health checks.
- User registration and login.
- Current-user authentication.
- Match information and scorecards.
- Ball-by-ball data and commentary.
- Predictions and leaderboard.
- Match chat.
- Push notification subscriptions.
- Administrative operations.

The live match feed is available through the WebSocket endpoint:

```text
/ws?matchId=demo&since=0
```

The REST API is served under `/api`.

## Documentation

See [ARCHITECTURE.md](ARCHITECTURE.md) for:

- System architecture.
- Database models.
- Real-time event flow.
- WebSocket reconnection and replay.
- Redis Pub/Sub.
- AI commentary and fallback design.
- Security and deployment decisions.

## Project Status

Krikbuzz Live includes a working full-stack application with live match simulation, persistent scorecards, real-time updates, fan engagement features, AI commentary, wicket notifications and offline PWA support.

The project is developed as a demonstration cricket platform and uses its own match simulator rather than a live international cricket data provider.