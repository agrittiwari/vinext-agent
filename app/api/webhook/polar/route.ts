import { Webhooks } from "@polar-sh/nextjs";

export const POST = Webhooks({
  webhookSecret: process.env.POLAR_WEBHOOK_SECRET!,
  onPayload: async (payload) => {
    // Handle payload...
    console.log("Polar webhook received:", payload);
  },
  // Add specific event handlers as needed
  // onOrderCreated: async (order) => ...,
  // onCustomerStateChanged: async (customerState) => ...,
});