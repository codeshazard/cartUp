# CartUp

**[Try CartUp on Vercel](https://cart-up.vercel.app/)**

CartUp helps people nearby combine grocery orders. Anyone can host or join. It started with a WhatsApp group of friends asking “Anyone ordering?” and sharing item links before one person placed the order. Hostels, flatmates, and apartment communities can use CartUp to coordinate the same arrangement.

**CartUp is a pilot. No real money moves through the site.** Checkout, refunds, and host payouts are simulated. During testing, you can try the flow with sample items and avoid placing a real store order.

## How it works

1. **Find an order.** Create an account or sign in. Enter your area or allow location access to see approximate pins on the map. Open a nearby room or follow an invite link.
2. **Host or ask for a host.** Start an order with a store, pickup spot, and time. If nobody is ordering, post a request. Requests stop appearing after five minutes without a check-in from the requester’s browser.
3. **Build the cart.** Buyers submit product links or upload screenshots, including screenshots with multiple items. The host can open product links and see photo-only requests directly in the cart. The host quotes each request, buyers approve their totals, and the room shows the agreed amounts. The host gets a combined shopping list of agreed requests.
4. **Lock and post proof.** After buyers complete test checkout, the host locks the room and has up to two minutes to post proof. Placement and proof must fit within the selected 10, 15, 20 or 30 minute order window. For Instamart, the host pastes the link copied from the store’s Share action. Room members open the same link, and Swiggy controls which details it displays. Other stores use an order ID and a receipt screenshot.
5. **Pick up or report an issue.** The buyer checks their items at pickup and shares a handoff code with the host. The host checks off each item on that buyer’s list and enters the code to confirm pickup. Issues can be reported from the room. The parties have 12 hours to resolve an open report before it escalates to the admin support desk. Admins can monitor active rooms, carts, and chat.

The room closes when all transactions settle or when the placement or proof deadline expires. Deadline closures mark held test payments as refunded. Paid buyers can rate the host once if proof was missed after locking. Closed rooms keep a read-only chat history and the order’s rating or report controls remain available as applicable. Host trust uses successfully completed orders as a share of locked attempts and shows how many were confirmed. Buyer trust uses pickups completed without a report as a share of paid orders in locked rooms. Buyer ratings appear separately from the host trust percentage.

## Cart and pickup workflow

New rooms use pickup on arrival. After posting proof, hosts can update an optional ETA, mark dispatch and start a 10, 15 or 30 minute pickup window when groceries arrive. Estimates are advisory. Reminders and status updates appear in the open room. Pickup codes appear only after readiness. Existing scheduled rooms keep their previous rules.

Buyers can signal they are on their way or request more time. A host may extend the window even after expiry. Expiration never settles funds. Uncollected purchases can be reported for resolution, and a store cancellation before arrival refunds all held test payments when no dispute is active.

Buyers can edit or remove unpaid requests while the cart is open and checkout is inactive. Editing clears any agreed price. Declining a quote asks the host for a new price. The host can lock once all buyers with items have paid.

On mobile, Chat counts new messages while the cart is open. Cart counts requests needing a host price or quotes needing buyer review. Reloading the room restores the selected panel in the same tab.

## Run locally

Requires Node.js 24.x and npm. A fresh local setup uses SQLite. CartUp uses React and Vite on the frontend and Express on the backend.

```sh
git clone https://github.com/codeshazard/cartUp.git
cd cartUp
npm ci
npm test
npm start
```

Open [http://localhost:3080](http://localhost:3080/). To test both roles, sign in with two accounts in separate browser profiles or use a private window for the second account. Account registration currently does not verify email ownership.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | Local port. Defaults to `3080`. |
| `COMMONCART_DB` | Optional path for the local SQLite database. Defaults to `commoncart.sqlite` at the repo root. |
| `MONGODB_URI` | MongoDB connection string. Enables MongoDB locally and is required on Vercel. |
| `MONGODB_DATABASE` | MongoDB database name. Defaults to `commoncart`. |
| `COMMONCART_ADMIN_PASSWORD` | Initial admin password for SQLite or MongoDB, 12–128 characters. Only activates an unconfigured account. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Optional Razorpay Test Mode credentials. Leave both unset for built-in simulated checkout. |

Startup reserves one support account on both databases. Sign in as `admin` or `admin@gmail.com`. New accounts remain locked until you set `COMMONCART_ADMIN_PASSWORD` on the server and restart or redeploy. Changing or removing this variable does not reset existing passwords. For SQLite you can also set or reset the password with `node server.mjs --setup-admin` and 8–128 characters on standard input.

## Deploy on Vercel

Import the GitHub repository and use the repository root as the project’s Root Directory. The checked-in `vercel.json` builds the React frontend to `frontend/dist`. HTTP requests route to Express through `api/gateway.mjs`, and `api/live.mjs` serves WebSockets. Set `MONGODB_URI` as a server-side environment variable and make sure Atlas allows connections from the deployment. Keep database credentials and admin passwords out of Git.

## Project layout

| Path | Purpose |
| --- | --- |
| `frontend/src/components/` | React views for authentication, discovery, rooms, profiles, and support. |
| `frontend/src/features/` | Chat rendering, interaction controllers, and realtime client. |
| `frontend/src/styles/` | CartUp styles. |
| `server/orders/` | Order states, proof, handoff, and report handling. |
| `server/storage/` | SQLite and MongoDB storage. |
| `server/payments/` | Optional Razorpay Test Mode integration. |
| `server.mjs`, `api/gateway.mjs` | Local and Vercel entry points. |

## Frontend

The current CartUp interface is served at the root URL. Vite bundles the React views, scripts and styles, and copies the local fonts from `frontend/public/fonts`. Run `npm run dev` with Express listening on port 3080 for frontend hot reload.

## Live updates

Discovery can create a room on an authenticated WebSocket. If the connection drops while creation is pending, the HTTP fallback reuses the same request ID. Open rooms get change notifications and fetch the updated room through the existing versioned API. MongoDB change streams fan out notifications across instances, with polling available when the socket is unavailable.
