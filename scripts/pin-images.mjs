// Names the three base images by their content instead of a tag that can change, as lines for .env.
// Usage, on a machine that reaches Docker Hub:  node scripts/pin-images.mjs >> .env      Repeat it to take in security updates, then test.
import { execFileSync } from "node:child_process";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
for (const [name, standard] of [
  ["NODE_IMAGE", "node:22-slim"],
  ["POSTGRES_IMAGE", "postgres:16"],
  ["CADDY_IMAGE", "caddy:2"],
]) {
  const image = process.env[name] ?? standard;
  if (image.includes("@sha256:")) {
    console.log(`${name}=${image}`);
    continue;
  }
  docker("pull", "--quiet", image);
  const digest = JSON.parse(docker("image", "inspect", "--format", "{{json .RepoDigests}}", image))[0];
  if (!digest) throw new Error(`${image} did not come from a registry, so it has no digest`);
  console.log(`${name}=${image}@${digest.split("@")[1]}`);
}
