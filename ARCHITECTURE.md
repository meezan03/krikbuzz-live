\# Krikbuzz Live — Architecture



\## 1. System Overview



Krikbuzz Live is a real-time cricket match centre built with a client-server architecture.



The React frontend communicates with the Express backend using REST APIs and WebSocket connections.



PostgreSQL stores users, matches, ball events, predictions, chat messages and AI commentary.



\## 2. Architecture Diagram



```text

&#x20;                 Fans / Admin

&#x20;                      |

&#x20;                      v

&#x20;            React + TypeScript UI

&#x20;                      |

&#x20;            HTTP API + WebSocket

&#x20;                      |

&#x20;                      v

&#x20;             Express API Server

&#x20;               /      |       \\

&#x20;              /       |        \\

&#x20;         Auth API  Match API  WebSocket Hub

&#x20;              \\       |        /

&#x20;               \\      |       /

&#x20;                PostgreSQL

&#x20;                      ^

&#x20;                      |

&#x20;               Ball Simulator

&#x20;                      |

&#x20;                 AI Services

&#x20;         Commentary / Ask / Moderation

```



\## 3. Technology Stack



\- Frontend: React, Vite, TypeScript and Tailwind CSS.

\- Backend: Node.js, Express and TypeScript.

\- Database: PostgreSQL.

\- ORM: Prisma.

\- Authentication: JWT and bcrypt.

\- Real-time communication: Native WebSocket using `ws`.

\- AI: Gemini API.



\## 4. Database Models



\### User

Stores user name, unique email, password hash and role.



\### Match

Stores teams, match status, current innings, current over, current ball and last sequence number.



\### Ball

Stores each delivery, sequence number, innings, over, runs, extras, legality and wicket information.



\### Prediction

Stores a user's predicted run bucket for a particular innings and over.



\### ChatMessage

Stores messages sent by fans in a match.



\### Commentary

Stores AI commentary associated with a particular ball.



\## 5. Important Design Decisions



\### Persistent Ball Sequence



Each match maintains an increasing ball sequence number. Every ball is saved in PostgreSQL before being broadcast to connected users.



\### WebSocket Reconnection



Clients reconnect using their last received sequence number. The backend replays missed balls in sequence order before delivering new live events.



\### Score Calculation



Only legal deliveries count towards the legal-ball total used to calculate overs. Extra deliveries such as wides and no-balls do not increase the legal-ball count.



\### Authentication and Authorization



Passwords are hashed using bcrypt. JWT is used for authentication. The backend checks the user's current role in PostgreSQL before allowing access to protected endpoints.



\### AI Processing



AI commentary must not block the live ball feed. Match Q\&A must be grounded in stored match data and must refuse unsupported statistics.



\## 6. Scalability and Trade-offs



\- Native WebSocket is selected to match the required `/ws` endpoint contract.

\- PostgreSQL provides persistent storage and ball replay.

\- Initial implementation targets a single backend instance.

\- Redis pub/sub is a planned enhancement for multi-instance event distribution.



\## 7. Current Implementation Status



\### Completed



\- PostgreSQL database setup.

\- Prisma schema and initial migration.

\- Express backend and health endpoint.

\- User signup and login.

\- Password hashing with bcrypt.

\- JWT authentication middleware.

\- Server-side role authorization.



\### Pending



\- Live match simulator.

\- Ball-by-ball REST API.

\- WebSocket delivery and replay.

\- Predictions and leaderboard.

\- Live chat and AI moderation.

\- AI commentary and match Q\&A.

\- Deployment and production testing.

