# Krikbuzz Live — System Architecture

## 1. System Overview

Krikbuzz Live is a full-stack, real-time cricket match centre built using a client-server architecture.

The React frontend communicates with a Node.js and Express backend through REST APIs and WebSocket connections.

PostgreSQL provides persistent storage for users, matches, ball events, predictions, chat messages, commentary and push notification subscriptions.

The backend runs a match simulator that generates ball events, updates match state and broadcasts live updates to connected clients.

Redis Pub/Sub supports event distribution between backend instances.

## 2. High-Level Architecture

```text
                    Fans / Admin
                         |
                         v
              React + TypeScript Frontend
                         |
                 REST API + WebSocket
                         |
                         v
                  Express Backend
                         |
          +--------------+---------------+
          |              |               |
          v              v               v
       Auth API       Match API      WebSocket Hub
          |              |               |
          |              v               |
          |        Ball Simulator        |
          |              |               |
          +--------------+---------------+
                         |
                         v
                  PostgreSQL
                         |
              +----------+----------+
              |                     |
              v                     v
         Match Data             User Data
              |
              v
        Redis Pub/Sub
              |
              v
      Connected Backend Instances

       AI Services             Push Services
           |                       |
           v                       v
       Gemini API              Web Push
           |
           v
    Local Commentary Fallback
```

## 3. Technology Stack

### Frontend

- React
- Vite
- TypeScript
- CSS
- Progressive Web App support

### Backend

- Node.js
- Express
- TypeScript
- Native WebSocket using `ws`

### Data and Infrastructure

- PostgreSQL
- Prisma ORM
- Redis Pub/Sub using `ioredis`

### AI and Notifications

- Google Gemini API
- Local commentary fallback
- Web Push
- VAPID authentication

## 4. Main Application Components

### 4.1 Frontend

The frontend provides:

- Live match centre.
- Live score and match status.
- First- and second-innings scorecards.
- Batting and bowling statistics.
- Ball-by-ball commentary.
- Fan predictions and leaderboard.
- User authentication.
- Match chat.
- Ask Krikbuzz interface.
- Wicket notification controls.
- Offline scorecard support.

The frontend retrieves initial match data through REST APIs and receives subsequent match events through WebSocket connections.

### 4.2 Backend API

The Express backend handles:

- Authentication and authorization.
- Match information.
- Ball and scorecard retrieval.
- Prediction submission.
- Leaderboard data.
- Chat messages.
- Commentary retrieval.
- Push notification subscriptions.
- Administrative operations.

### 4.3 Ball Simulator

The match simulator generates cricket delivery events.

Each delivery contains information such as:

- Match ID.
- Sequence number.
- Innings.
- Over number.
- Ball position.
- Batter and bowler.
- Batting runs.
- Extra runs.
- Total runs.
- Extra type.
- Legal delivery status.
- Wicket status.

The simulator updates the match state and stores ball events in PostgreSQL.

Legal deliveries determine the over progression. Wides and no-balls are recorded as extra deliveries and do not count towards the legal-ball total.

The simulator supports innings transitions and match completion.

### 4.4 WebSocket and Live Updates

The application uses WebSocket connections for live match updates.

Clients connect using:

```text
/ws?matchId=demo&since=0
```

Each match maintains an increasing sequence number.

When a client reconnects, it can provide its last received sequence number. The backend uses this information to replay missed ball events before continuing with live updates.

This helps clients recover from temporary network interruptions without relying entirely on a page refresh.

### 4.5 Redis Pub/Sub

Redis Pub/Sub distributes match events between backend instances.

The simulator publishes events, and connected WebSocket servers subscribe to the relevant event channel.

This separates event generation from event delivery and supports multi-instance deployment.

### 4.6 AI Commentary

The commentary service processes ball events asynchronously so that AI generation does not block live score updates.

The commentary generation flow is:

1. A ball event is generated and saved.
2. The event is queued for commentary generation.
3. The service attempts to generate commentary using Gemini.
4. Successful Gemini responses are stored with the `GEMINI` source.
5. If Gemini is unavailable or its quota is exhausted, local fallback commentary is generated and stored with the `LOCAL` source.
6. Commentary is retrieved through the match API and displayed alongside its associated delivery.

The fallback ensures that commentary can continue even when the external AI service is unavailable.

### 4.7 Fan Predictions and Leaderboard

Fans can submit run-bucket predictions for eligible live overs.

The backend validates submissions, including:

- User authentication.
- Match status.
- Prediction eligibility.
- Duplicate submissions for the same over.

Prediction records are stored in PostgreSQL and used by the leaderboard functionality.

### 4.8 Live Chat

The match chat feature allows authenticated users to exchange match-related messages.

Messages are stored in PostgreSQL and handled through backend API routes.

### 4.9 Push Notifications

The application uses Web Push with VAPID credentials.

Users can enable browser notifications, and their push subscriptions are stored in PostgreSQL.

Wicket events trigger notification delivery to subscribed clients.

### 4.10 Progressive Web App and Offline Scorecards

The frontend includes:

- Web app manifest.
- Service worker.
- Offline scorecard caching.
- Cached scorecard access when network connectivity is unavailable.

The offline functionality is designed to make previously cached scorecard information accessible without an active connection.

## 5. Database Design

The application uses PostgreSQL with Prisma ORM.

### User

Stores:

- User name.
- Unique email.
- Password hash.
- Role (`FAN` or `ADMIN`).

### Match

Stores:

- Teams.
- Match format.
- Match status.
- Current innings.
- Current over and ball position.
- Last ball sequence.
- Match result information.

### Ball

Stores:

- Match relationship.
- Unique event sequence within the match.
- Innings.
- Over and ball position.
- Batter and bowler.
- Batting runs.
- Extra runs.
- Total runs.
- Extra type.
- Legal delivery status.
- Wicket status and type.

### Prediction

Stores:

- User relationship.
- Match relationship.
- Innings and over.
- Predicted run bucket.
- Prediction information used by leaderboard functionality.

### ChatMessage

Stores:

- Match relationship.
- User relationship.
- Message content.
- Creation timestamp.

### Commentary

Stores:

- Match relationship.
- Associated ball.
- Commentary text.
- Commentary source (`GEMINI` or `LOCAL`).
- Creation timestamp.

### PushSubscription

Stores browser push subscription information associated with users.

## 6. Important Design Decisions

### Persistent Match State

Match state and ball events are stored in PostgreSQL rather than relying on browser memory.

This allows connected clients to retrieve the same match state.

### Sequence-Based Event Replay

Every generated ball receives an increasing sequence number.

Clients can reconnect using their last received sequence and request missed events.

### Legal-Ball Calculation

Only legal deliveries contribute to the legal-ball count used to calculate overs.

Wides and no-balls are stored as deliveries but do not advance the legal-ball count.

### Asynchronous AI Commentary

Gemini requests run independently of the main live scoring flow.

Local fallback commentary provides continuity when the external AI service is unavailable.

### Authentication and Authorization

Passwords are hashed with bcrypt.

JWT authentication is used for protected requests. User roles are checked on the backend before allowing administrative operations.

### Offline Availability

The service worker caches scorecard information so previously available scorecards can be accessed offline.

## 7. Deployment Architecture

| Component     | Hosting           |
| ------------- | ----------------- |
| Frontend      | Vercel            |
| Backend       | Render            |
| PostgreSQL    | Neon              |
| Redis         | Upstash           |
| AI commentary | Google Gemini API |

The frontend communicates with the deployed backend using the configured API URL.

The backend uses environment-based configuration for database connections, authentication, Redis, AI services and push notifications.

Prisma migrations are applied during backend deployment.

## 8. Reliability and Scalability

The application includes several reliability mechanisms:

- Persistent match and ball storage.
- Sequence-based event replay.
- Redis Pub/Sub for event distribution.
- Asynchronous commentary generation.
- Local commentary fallback.
- Offline scorecard caching.
- Server-side authentication and authorization.

These design choices help separate live scoring, event distribution, AI processing and frontend presentation.

## 9. Implementation Scope

Krikbuzz Live is a demonstration cricket platform with an internally generated match simulation.

It does not depend on a real international cricket API for its demo match data.

The application focuses on demonstrating full-stack development, real-time communication, persistent data management, AI integration, user engagement and deployment.