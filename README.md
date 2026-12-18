# CartUp

**[Try CartUp on Vercel](https://cart-up.vercel.app/)**

CartUp helps people nearby combine grocery orders. Anyone can host or join. It started with a WhatsApp group of friends asking “Anyone ordering?” and sharing item links before one person placed the order. Hostels, flatmates, and apartment communities can use CartUp to coordinate the same arrangement.

**CartUp is a pilot. No real money moves through the site.** Checkout, refunds, and host payouts are simulated. During testing, you can try the flow with sample items and avoid placing a real store order.

## How it works

1. **Find an order.** Create an account or sign in. Enter your area or allow location access to see approximate pins on the map. Open a nearby room or follow an invite link.
2. **Host or ask for a host.** Start an order with a store, pickup spot, and time. If nobody is ordering, post a request. Requests stop appearing after five minutes without a check-in from the requester’s browser.
3. **Build the cart.** Buyers submit product links or upload screenshots, including screenshots with multiple items. The host can open product links and see photo-only requests directly in the cart. The host quotes each request, buyers approve their totals, and the room shows the agreed amounts. The host gets a combined shopping list of agreed requests.
4. **Lock and post proof.** After buyers complete test checkout, the host locks the room and has up to two minutes to post proof. Placement and proof must fit within 30 minutes of the room opening. For Instamart, the host pastes the link copied from the store’s Share action. Room members open the same link, and Swiggy controls which details it displays. Other stores use an order ID and a receipt screenshot.
5. **Pick up or report an issue.** The buyer checks their items at pickup and shares a handoff code with the host. The host checks off each item on that buyer’s list and enters the code to confirm pickup. Issues can be reported from the room. The parties have 12 hours to resolve an open report before it escalates to the admin support desk. Admins can monitor active rooms, carts, and chat.

The room closes when all transactions settle or when the placement or proof deadline expires. Deadline closures mark held test payments as refunded. Paid buyers can rate the host once if proof was missed after locking. Closed rooms keep a read-only chat history and the order’s rating or report controls remain available as applicable. Host trust uses successfully completed orders as a share of locked attempts and shows how many were confirmed. Buyer trust uses pickups completed without a report as a share of paid orders in locked rooms. Buyer ratings appear separately from the host trust percentage.

## Run locally

Requires Node.js 24.x and npm. A fresh local setup uses SQLite. The frontend uses React and Vite, and the backend uses Express.

```sh
git clone https://github.com/codeshazard/cartUp.git
cd cartUp
npm ci
npm start
```

npm start builds the React frontend and starts Express. Open [http://localhost:3080](http://localhost:3080/). To test both roles, sign in with two accounts in separate browser profiles or use a private window for the second account. Account registration currently does not verify email ownership.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | Local port. Defaults to `3080`. |
| `COMMONCART_DB` | Optional path for the local SQLite database. Defaults to `commoncart.sqlite` at the repo root. |
| `MONGODB_URI` | MongoDB connection string. Enables MongoDB locally and is required on Vercel. |
| `MONGODB_DATABASE` | MongoDB database name. Defaults to `commoncart`. |
| `COMMONCART_ADMIN_PASSWORD` | Optional initial admin password for MongoDB, 12–128 characters. Used only if the hosted admin account has yet to be created. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Optional Razorpay Test Mode credentials. Leave both unset for built-in simulated checkout. |

For SQLite, run `node server.mjs --setup-admin` and provide an 8–128 character password on standard input, then start the app and sign in as `admin`. With MongoDB, set the hosted admin password before starting the app, then sign in as `admin`.

## Deploy on Vercel

Import the GitHub repository and use the repository root as the project’s Root Directory. The checked-in `vercel.json` runs the Vite build and publishes `frontend/dist`. API requests route to the Express app through `api/gateway.mjs`. Set `MONGODB_URI` as a server-side environment variable and make sure Atlas allows connections from the deployment. Keep database credentials and admin passwords out of Git.

## Project layout

| Path | Purpose |
| --- | --- |
| `frontend/src/components/` | React views for authentication, discovery, rooms, and support. |
| `frontend/src/features/` | API client and behavior for chat, discovery, rooms, checkout, and support. |
| `frontend/src/styles/` | Site styling. |
| `server/server.mjs` | Express app, API handling, and local static serving. |
| `server/orders/` | Order states, proof, handoff, and report handling. |
| `server/storage/` | SQLite and MongoDB storage. |
| `server/payments/` | Optional Razorpay Test Mode integration. |
| `server.mjs`, `api/gateway.mjs` | Local and Vercel entry points. |

## API and database behavior

The browser calls same-origin endpoints under /api. The existing gateway URL still works for older clients. Room updates support version-based polling, and mutations retain revision checks to prevent concurrent writes from overwriting each other.

MongoDB session validation reads the session and its account in one database operation. Discovery reads upcoming open rooms and recently active requests in parallel, and MongoDB leaves cart and chat payloads out of nearby room results. The presence update uses an index on request owner and last-seen time.

Use npm run dev for Vite hot reload while the Express server listens on port 3080 in another terminal. The Vite dev server proxies API calls to Express.

## Live room updates

CartUp uses authenticated WebSockets at /api/live to notify room members of changes. Discovery uses the socket to create rooms when connected. If a connection drops before the reply arrives, the HTTP fallback reuses the same request ID. Room sockets carry change notifications, and the existing versioned HTTP endpoint serves authorized room data. MongoDB change streams share updates across Vercel instances. For local SQLite, Express sends notifications within the server process. When a socket is unavailable, the browser falls back to polling.
