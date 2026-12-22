import type { NextConfig } from "next";

// Only the public verification key is distributed with production builds.
// A project environment override takes precedence on the next deployment.
const productionVerificationKey = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoIB1GR6jOuLEgCXlanRk
LKJxPIb6kcRFMyCN7zvhAKnNz0LK+lMlHZhGI3o4Q5dvuFH8Eb+QapBVHpyNxdbA
AkJ2ZkjpH7tf56VeLBBriQfjievVLSM6CNVY8JOjU/MQ1S6FjouZCGtSIEGPo4+v
cpof3K4nXLXuCShuX/Bss6C05Vug0OgZt2zRjSyAfhejQ13gd3rvCJcISJa98zvX
hw5erp1BuvWgvVTodEup0WUQdVNScuElDkykKgHXtqZbmk8KBuHbw4I4+FcOAeSa
FXyqbOXauUCv6+N2TjaFF1s3wqcfvZ8B8NI82KJ2tX5B4wc/xXLKaDqKKl1JGPSH
36159v4KKxcc+zTqvM/xnIv0Uvfba5HFoCzwWdjUzFXg7iKxFsKeWqal+LxkILyi
tTo7eH3GR6HBWxKUYSwsovaG1ezbnZRPk4CwMO3m7yB8CHRYyowqZyimL8HqN0QR
B2KG7VWpC1h8J6ry8BtHW1IPHymjnxS3qAADHH1kIgITAgMBAAE=
-----END PUBLIC KEY-----`;

const nextConfig: NextConfig = {
  agentRules: false,
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  env: {
    ...(process.env.VERCEL_ENV === "production" ? {
      BROWSER_JWT_PUBLIC_KEY: process.env.BROWSER_JWT_PUBLIC_KEY || productionVerificationKey,
    } : {}),
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
