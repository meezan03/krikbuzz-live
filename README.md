\# Krikbuzz Live



A real-time cricket match centre built for India AI Open Round 2.



Krikbuzz Live brings live ball-by-ball updates, match scorecards, fan predictions, live chat, AI commentary and match-related Q\&A into one mobile-first application.



\## Tech Stack



\- Frontend: React, Vite, TypeScript, Tailwind CSS

\- Backend: Node.js, Express, TypeScript

\- Database: PostgreSQL

\- ORM: Prisma

\- Authentication: JWT and bcrypt

\- Real-time communication: WebSocket

\- AI: Gemini API



\## Project Setup



\### Prerequisites



\- Node.js

\- PostgreSQL

\- npm



\### Backend Setup



```bash

cd server

npm install

```



Create a `.env` file using `.env.example` as a reference. Configure your PostgreSQL connection and JWT secret.



Run the database migration:



```bash

npx prisma migrate dev

```



Start the backend:



```bash

npm run dev

```



The API runs on port 5000 by default.



\### Frontend Setup



Open another terminal:



```bash

cd client

npm install

npm run dev

```



\## Implemented API Endpoints



| Method | Endpoint | Status |

|---|---|---|

| GET | /api/health | Implemented |

| POST | /api/auth/signup | Implemented |

| POST | /api/auth/login | Implemented |

| GET | /api/auth/me | Implemented |

| GET | /api/admin/test | Implemented |



\## Planned Features



\- Persistent live cricket match simulator

\- Ball-by-ball WebSocket updates and replay

\- Accurate live scorecard

\- Fan over-run predictions and leaderboard

\- Real-time moderated chat

\- AI-generated ball commentary

\- Grounded match Q\&A

\- Mobile-first responsive interface



\## Security



\- Passwords are hashed using bcrypt.

\- Authentication uses JWT.

\- User roles are verified server-side against PostgreSQL.

\- Environment secrets are excluded from version control.



\## Project Documentation



See \[ARCHITECTURE.md](ARCHITECTURE.md) for system architecture, data model and design decisions.



\## Development Status



This project is under active development for India AI Open Round 2.

