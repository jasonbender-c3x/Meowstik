import { GoogleGenAI } from "@google/genai";

const DEFAULT_VERTEX_LOCATION = "global";

export function createGoogleGenAI(options: { apiVersion?: string } = {}): GoogleGenAI {
  const project = process.env.GOOGLE_CLOUD_PROJECT;
  if (!project) {
    throw new Error("GOOGLE_CLOUD_PROJECT is required for Vertex AI");
  }

  return new GoogleGenAI({
    vertexai: true,
    project,
    location: process.env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION,
    ...options,
  });
}

export function isVertexAIConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLOUD_PROJECT);
}
