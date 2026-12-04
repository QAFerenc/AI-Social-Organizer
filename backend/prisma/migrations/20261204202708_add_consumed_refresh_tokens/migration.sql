-- CreateTable
CREATE TABLE "ConsumedRefreshToken" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsumedRefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConsumedRefreshToken_tokenHash_key" ON "ConsumedRefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "ConsumedRefreshToken_sessionId_idx" ON "ConsumedRefreshToken"("sessionId");

-- AddForeignKey
ALTER TABLE "ConsumedRefreshToken" ADD CONSTRAINT "ConsumedRefreshToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
