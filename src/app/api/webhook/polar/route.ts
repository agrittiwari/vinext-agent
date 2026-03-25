// TODO: Migrate to @polar-sh/sdk - commented out for vinext migration
// import { Webhooks } from "@polar-sh/nextjs";

// export const POST = Webhooks({
//   webhookSecret: process.env.POLAR_WEBHOOK_SECRET!,
//   onPayload: async (payload) => {
//     // Handle payload...
//     console.log("Polar webhook received:", payload);
//   },
//   // Add specific event handlers as needed
//   // onOrderCreated: async (order) => ...,
// });

export const POST = () => {
  return new Response("Webhook temporarily disabled during migration", { status: 503 });
};
