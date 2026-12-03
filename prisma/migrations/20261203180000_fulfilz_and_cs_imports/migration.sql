-- CreateTable
CREATE TABLE "FulfilzSnapshot" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FulfilzSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FulfilzOrder" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "fulfilzOrderId" TEXT NOT NULL,
    "shopifyOrderName" TEXT,
    "orderId" TEXT,
    "status" TEXT NOT NULL,
    "productCost" DECIMAL(12,2) NOT NULL,
    "shippingCost" DECIMAL(12,2) NOT NULL,
    "otherFees" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "trackingNumber" TEXT,
    "fulfilzCreatedAt" TIMESTAMP(3),
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FulfilzOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CsRundown" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CsRundown_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CsRundownItem" (
    "id" TEXT NOT NULL,
    "rundownId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "customer" TEXT,
    "orderName" TEXT,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "link" TEXT,

    CONSTRAINT "CsRundownItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FulfilzSnapshot_storeId_capturedAt_idx" ON "FulfilzSnapshot"("storeId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FulfilzOrder_storeId_fulfilzOrderId_key" ON "FulfilzOrder"("storeId", "fulfilzOrderId");

-- CreateIndex
CREATE INDEX "FulfilzOrder_storeId_shopifyOrderName_idx" ON "FulfilzOrder"("storeId", "shopifyOrderName");

-- CreateIndex
CREATE UNIQUE INDEX "CsRundown_storeId_date_key" ON "CsRundown"("storeId", "date");

-- CreateIndex
CREATE INDEX "CsRundown_storeId_date_idx" ON "CsRundown"("storeId", "date");

-- CreateIndex
CREATE INDEX "CsRundownItem_rundownId_idx" ON "CsRundownItem"("rundownId");

-- AddForeignKey
ALTER TABLE "FulfilzSnapshot" ADD CONSTRAINT "FulfilzSnapshot_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfilzOrder" ADD CONSTRAINT "FulfilzOrder_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FulfilzOrder" ADD CONSTRAINT "FulfilzOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CsRundown" ADD CONSTRAINT "CsRundown_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CsRundownItem" ADD CONSTRAINT "CsRundownItem_rundownId_fkey" FOREIGN KEY ("rundownId") REFERENCES "CsRundown"("id") ON DELETE CASCADE ON UPDATE CASCADE;
