// TODO: Migrate to @polar-sh/sdk - commented out for vinext migration
// import { Checkout } from "@polar-sh/nextjs";

// export const GET = Checkout({
//   accessToken: process.env.POLAR_ACCESS_TOKEN!,
//   successUrl: "/confirmation?checkout_id={CHECKOUT_ID}",
//   server: "sandbox", // Use 'production' when ready
// });

export const GET = () => {
  return new Response("Checkout temporarily disabled during migration", { status: 503 });
};
