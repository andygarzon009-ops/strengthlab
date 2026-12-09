-- A photo the athlete attached to a coach message (form check, physique,
-- a meal, a machine). Public Vercel Blob URL under coach/<userId>/.
ALTER TABLE "TrainerMessage" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
