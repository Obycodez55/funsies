import type { BloomProfile, GradeProfile } from "./types";

export const noBloomProfile: BloomProfile = {
  strength: 0,
  radius: 0,
  threshold: 1,
};

export const spaceBloomProfile: BloomProfile = {
  strength: 0.85,
  radius: 0.55,
  threshold: 0.72,
};

export const defaultGradeProfile: GradeProfile = {
  grain: 0.035,
  vignette: 0.5,
  cold: 0.6,
  exposure: 1.15,
};

export const waterlineBloomProfile: BloomProfile = {
  strength: 0.32,
  radius: 0.65,
  threshold: 1.0,
};

export const waterlineGradeProfile: GradeProfile = {
  grain: 0.018,
  vignette: 0.42,
  cold: 0.0,
  exposure: 1.0,
};
