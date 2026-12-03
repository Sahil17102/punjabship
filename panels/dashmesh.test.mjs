import test from 'node:test'
import assert from 'node:assert/strict'
import { createDashmeshClient, mapDashmeshTracking, validateDashmeshOrder } from './dashmesh.mjs'

const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const order = {
  order_number: 'PS-DM-1', invoice_no: 'INV-1', package_weight: 1000, package_length: 20, package_breadth: 15, package_height: 10,
  consignee: { name: 'Buyer', phone: '1234567890', email: 'buyer@example.com', address: 'One Street', address_line_2: 'Suite 2', city: 'Toronto', state: 'ON', pincode: 'M5V 2T6', country: 'Canada', country_code: 'CA' },
  pickup: { name: 'Seller', phone: '9999999999', email: 'seller@example.com', warehouse_name: 'Seller Co', address: 'Market Road', address_line_2: 'Sector 1', city: 'Delhi', state: 'Delhi', pincode: '110001' },
  order_items: [{ name: 'Shirt', hsn: '6109', qty: 2, price: 500 }],
  __seller: { email: 'seller@example.com' },
  __dashmeshKyc: { type: 'GSTIN', number: '22ABCDE1234F1Z5', filename: 'gst.pdf', filedata: 'BASE64' },
}

test('Dashmesh authenticates, lists services and creates an international shipment', async () => {
  const calls = []
  const client = createDashmeshClient({ username: 'api-user', password: 'secret', accountCode: 'ACCOUNT', fetchImpl: async (url, options = {}) => {
    calls.push({ url, options })
    if (url.endsWith('/token')) return jsonResponse({ access_token: 'token', expires_in: 3600 })
    if (url.endsWith('/api/service/list')) return jsonResponse({ Status: true, Data: [{ ServiceName: 'DHL_EXP', Network: 'DHL' }] })
    if (url.endsWith('/api/shipment/create')) return jsonResponse({ Status: true, Data: { AwbNo: 'DM100', Destination: 'CANADA', ChargeableWeight: '1', TotalCharges: '1200', TrackingNumbers: [{ TrackingNo: 'DHL100', LabelUrl: 'https://labels.example/1.pdf' }] } })
    throw new Error(`Unexpected URL: ${url}`)
  } })
  const services = await client.listServices()
  const result = await client.createShipment(order, services[0].code)
  const loginCall = calls.find((call) => call.url.endsWith('/token'))
  const createCall = calls.find((call) => call.url.endsWith('/api/shipment/create'))
  const payload = JSON.parse(createCall.options.body)

  assert.equal(services[0].code, 'DHL_EXP')
  assert.equal(result.awb, 'DM100')
  assert.equal(payload.AccountCode, 'ACCOUNT')
  assert.equal(payload.Receiver.ReceiverCountry, 'CA')
  assert.equal(payload.PackageDetails.PackageDetail[0].ActualWeight, 1)
  assert.equal(payload.AdditionalDetails.ProductDetails[0].Qty, 2)
  assert.match(loginCall.options.headers.Authorization, /^Basic /)
  assert.equal(loginCall.options.headers.grant_type, 'client_credentials')
  assert.equal(String(loginCall.options.body), 'grant_type=client_credentials')
  assert.equal(createCall.options.headers.Authorization, 'Bearer token')
})

test('Dashmesh supports DHL OTP send and verify endpoints', async () => {
  const calls = []
  const client = createDashmeshClient({ username: 'api-user', password: 'secret', accountCode: 'ACCOUNT', fetchImpl: async (url, options = {}) => {
    calls.push({ url, options })
    if (url.endsWith('/token')) return jsonResponse({ access_token: 'token', expires_in: 3600 })
    return jsonResponse({ Status: true, Data: { Message: 'OK' } })
  } })
  await client.sendDhlOtp(order)
  await client.verifyDhlOtp(order, '123456')
  const sendPayload = JSON.parse(calls.find((call) => call.url.endsWith('/send-otp')).options.body)
  const verifyPayload = JSON.parse(calls.find((call) => call.url.endsWith('/verify-otp')).options.body)
  assert.equal(sendPayload.ConsigneeCountry, 'CA')
  assert.equal(verifyPayload.OTP, '123456')
})

test('Dashmesh tracking maps documented events to PunjabShip statuses', () => {
  const mapped = mapDashmeshTracking({ Status: true, Data: { Awbno: 'DM100', Destination: 'CANADA', Forwarder: 'DHL', ForwardingNo: 'DHL100', Events: [{ EventDate: '2026-12-02T00:00:00', EventTime: '10:30:00', EventCode: 'DEL', EventDescription: 'DELIVERED', Location: 'TORONTO', ReceiverName: 'Buyer' }] } }, order)
  assert.equal(mapped.status, 'delivered')
  assert.equal(mapped.history[0].location, 'TORONTO')
  assert.equal(mapped.forwarding_number, 'DHL100')
})

test('Dashmesh validation requires KYC and international invoice fields', () => {
  const invalid = { ...order, __dashmeshKyc: {}, order_items: [] }
  const missing = validateDashmeshOrder(invalid, 'DHL_EXP')
  assert.ok(missing.includes('sender KYC file'))
  assert.ok(missing.includes('invoice items'))
})

test('Dashmesh refuses a successful shipment response without an AWB', async () => {
  const client = createDashmeshClient({ username: 'api-user', password: 'secret', accountCode: 'ACCOUNT', fetchImpl: async (url) => url.endsWith('/token') ? jsonResponse({ access_token: 'token', expires_in: 3600 }) : jsonResponse({ Status: true, Data: {} }) })
  await assert.rejects(() => client.createShipment(order, 'DHL_EXP'), /did not return an AWB/)
})
