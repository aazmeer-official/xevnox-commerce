// Runs before each package build, so files of deleted modules never end up in a published package.
import { rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
