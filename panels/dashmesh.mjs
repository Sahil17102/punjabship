import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const text = (value) => String(value ?? '').trim()
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0
const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0
const dateOnly = (value = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(value))

const configCandidates = [...new Set([
  process.env.PUNJABSHIP_SHARED_DIR ? resolve(process.env.PUNJABSHIP_SHARED_DIR, 'dashmesh.env') : '',
  resolve(process.cwd(), '../shared/dashmesh.env'),
  resolve(process.cwd(), '../../../shared/dashmesh.env'),
  '/var/www/punjabship/shared/dashmesh.env',
].filter(Boolean))]
let configPath = configCandidates[0]
for (const candidate of configCandidates) {
  try {
    const config = readFileSync(candidate, 'utf8')
    configPath = candidate
    for (const line of config.split(/\r?\n/)) {
      const match = line.match(/^\s*(DASHMESH_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (!match || process.env[match[1]]) continue
      process.env[match[1]] = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, a, b) => a ?? b)
    }
    break
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

const statusFromEvent = (event = {}) => {
  const value = text(event.EventDescription || event.EventCode).toLowerCase()
  if (value.includes('delivered') || value === 'del') return 'delivered'
  if (value.includes('out for delivery') || value === 'out') return 'out_for_delivery'
  if (value.includes('cancel')) return 'cancelled'
  if (value.includes('rto')) return 'rto_in_transit'
  if (value.includes('transit') || value.includes('dispatch') || value.includes('depart') || value.includes('arriv')) return 'in_transit'
  return 'shipment_created'
}

const eventDateTime = (event = {}) => {
  const date = text(event.EventDate)
  const time = text(event.EventTime)
  if (!date) return time
  const day = date.includes('T') ? date.slice(0, 10) : date
  return time ? `${day}T${time.length === 5 ? `${time}:00` : time}` : date
}

export const mapDashmeshTracking = (response, order = {}) => {
  const data = response?.Data || response?.data || response || {}
  const events = Array.isArray(data.Events) ? data.Events : []
  const latest = events[0] || {}
  const status = events.length ? statusFromEvent(latest) : text(order.status || 'shipment_created')
  return {
    id: order.id,
    order_id: order.order_id || order.id,
    order_number: order.order_number,
    awb_number: text(data.Awbno || data.AwbNo || order.awb_number),
    courier_name: 'Dashmesh Express',
    status,
    shipment_info: text(latest.EventDescription || order.provider_last_status || 'Shipment created'),
    forwarding_number: text(data.ForwardingNo),
    forwarder: text(data.Forwarder),
    destination: text(data.Destination),
    history: events.map((event) => ({
      status_code: statusFromEvent(event),
      event_time: eventDateTime(event),
      location: text(event.Location),
      message: text(event.EventDescription),
      receiver_name: text(event.ReceiverName),
    })),
    payment_type: order.payment_type || order.order_type || 'prepaid',
  }
}

export const validateDashmeshOrder = (order = {}, service = '') => {
  const consignee = order.consignee || {}
  const pickup = order.pickup || {}
  const kyc = order.__dashmeshKyc || {}
  const required = [
    ['order number', order.order_number], ['Dashmesh service', service],
    ['sender name', pickup.name || pickup.warehouse_name], ['sender phone', pickup.phone],
    ['sender address line 1', pickup.address || pickup.address_line_1], ['sender city', pickup.city],
    ['sender state', pickup.state], ['sender postal code', pickup.pincode],
    ['receiver name', consignee.name], ['receiver phone', consignee.phone],
    ['receiver address line 1', consignee.address_line_1 || consignee.address], ['receiver city', consignee.city],
    ['receiver postal code', consignee.pincode], ['receiver country code', consignee.country_code || order.country_code],
    ['sender KYC type', kyc.type], ['sender KYC number', kyc.number], ['sender KYC file', kyc.filedata],
  ]
  const missing = required.filter(([, value]) => !text(value)).map(([label]) => label)
  for (const [label, value] of [['weight', order.package_weight], ['length', order.package_length], ['breadth', order.package_breadth], ['height', order.package_height]]) {
    if (!positive(value)) missing.push(label)
  }
  if (!Array.isArray(order.order_items) || !order.order_items.length) missing.push('invoice items')
  return [...new Set(missing)]
}

export const createDashmeshClient = ({
  username = process.env.DASHMESH_USERNAME,
  password = process.env.DASHMESH_PASSWORD,
  accountCode = process.env.DASHMESH_ACCOUNT_CODE,
  baseUrl = process.env.DASHMESH_API_BASE_URL || 'https://api.dashmeshexpress.com',
  defaultService = process.env.DASHMESH_SERVICE || 'DHL_EXP',
  goodsType = process.env.DASHMESH_GOODS_TYPE || 'NDox',
  packageType = process.env.DASHMESH_PACKAGE_TYPE || 'PACKAGE',
  currencyCode = process.env.DASHMESH_CURRENCY || 'INR',
  termsOfSale = process.env.DASHMESH_TERMS_OF_SALE || 'CIF',
  reasonForExport = process.env.DASHMESH_REASON_FOR_EXPORT || 'GIFT',
  dutyTax = process.env.DASHMESH_DUTY_TAX || 'DDU',
  csbType = process.env.DASHMESH_CSB_TYPE || 'CSB 4',
  fetchImpl = fetch,
} = {}) => {
  const settings = {
    username: text(username), password: text(password), accountCode: text(accountCode), baseUrl: text(baseUrl).replace(/\/+$/, ''),
    defaultService: text(defaultService), goodsType: text(goodsType), packageType: text(packageType), currencyCode: text(currencyCode),
    termsOfSale: text(termsOfSale), reasonForExport: text(reasonForExport), dutyTax: text(dutyTax), csbType: text(csbType),
  }
  let token = ''
  let tokenExpiresAt = 0

  const configured = () => Boolean(settings.username && settings.password && settings.accountCode)
  const responseData = async (response) => {
    const raw = await response.text()
    let data
    try { data = raw ? JSON.parse(raw) : null } catch { data = raw }
    const providerError = data?.Error?.Message || data?.Error || data?.error_description || data?.error
    if (!response.ok || data?.Status === false) {
      throw Object.assign(new Error(text(providerError || data?.Message || `Dashmesh Express returned HTTP ${response.status}.`)), {
        statusCode: response.status >= 400 && response.status < 500 ? response.status : 502,
        providerResponse: data,
      })
    }
    return data
  }
  const login = async (force = false) => {
    if (!configured()) throw Object.assign(new Error('Dashmesh username, password and account code are required.'), { statusCode: 400 })
    if (!force && token && Date.now() < tokenExpiresAt - 60_000) return token
    const response = await fetchImpl(`${settings.baseUrl}/token`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${settings.username}:${settings.password}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        grant_type: 'client_credentials',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
      signal: AbortSignal.timeout(30_000),
    })
    const data = await responseData(response)
    token = text(data?.access_token)
    if (!token) throw Object.assign(new Error('Dashmesh authentication succeeded without returning an access token.'), { statusCode: 502 })
    tokenExpiresAt = Date.now() + Math.max(300, number(data?.expires_in) || 3600) * 1000
    return token
  }
  const request = async (path, { method = 'GET', body, timeout = 60_000 } = {}, retry = true) => {
    const bearer = await login()
    const response = await fetchImpl(`${settings.baseUrl}${path}`, {
      method,
      headers: { Accept: 'application/json', Authorization: `Bearer ${bearer}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeout),
    })
    if (response.status === 401 && retry) { await login(true); return request(path, { method, body, timeout }, false) }
    return responseData(response)
  }
  const save = () => {
    const values = {
      DASHMESH_USERNAME: settings.username, DASHMESH_PASSWORD: settings.password, DASHMESH_ACCOUNT_CODE: settings.accountCode,
      DASHMESH_API_BASE_URL: settings.baseUrl, DASHMESH_SERVICE: settings.defaultService, DASHMESH_GOODS_TYPE: settings.goodsType,
      DASHMESH_PACKAGE_TYPE: settings.packageType, DASHMESH_CURRENCY: settings.currencyCode,
      DASHMESH_TERMS_OF_SALE: settings.termsOfSale, DASHMESH_REASON_FOR_EXPORT: settings.reasonForExport,
      DASHMESH_DUTY_TAX: settings.dutyTax, DASHMESH_CSB_TYPE: settings.csbType,
    }
    mkdirSync(dirname(configPath), { recursive: true })
    const tempPath = `${configPath}.tmp-${process.pid}`
    writeFileSync(tempPath, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { mode: 0o600 })
    chmodSync(tempPath, 0o600); renameSync(tempPath, configPath); chmodSync(configPath, 0o600)
    for (const [key, value] of Object.entries(values)) process.env[key] = value
  }
  const configure = async (next = {}) => {
    const previous = { ...settings }
    Object.assign(settings, {
      username: text(next.username) || settings.username, password: text(next.password) || settings.password,
      accountCode: text(next.accountCode) || settings.accountCode,
      baseUrl: (text(next.baseUrl) || settings.baseUrl).replace(/\/+$/, ''),
      defaultService: text(next.defaultService) || settings.defaultService,
      goodsType: text(next.goodsType) || settings.goodsType, packageType: text(next.packageType) || settings.packageType,
      currencyCode: text(next.currencyCode) || settings.currencyCode, termsOfSale: text(next.termsOfSale) || settings.termsOfSale,
      reasonForExport: text(next.reasonForExport) || settings.reasonForExport,
      dutyTax: text(next.dutyTax) || settings.dutyTax, csbType: text(next.csbType) || settings.csbType,
    })
    token = ''; tokenExpiresAt = 0
    try { await login(true); await listServices(); save() } catch (error) { Object.assign(settings, previous); token = ''; tokenExpiresAt = 0; throw error }
    return true
  }
  const listServices = async () => {
    const data = await request('/api/service/list')
    return (Array.isArray(data?.Data) ? data.Data : []).map((item) => ({
      code: text(item.ServiceName), name: text(item.ServiceName), network: text(item.Network),
    })).filter((item) => item.code)
  }
  const listCountries = async () => {
    const data = await request('/api/Service/country-list')
    return (Array.isArray(data?.Data) ? data.Data : []).map((item) => ({ code: text(item.CountryCode), name: text(item.CountryName) })).filter((item) => item.code)
  }
  const otpPayload = (order = {}) => {
    const consignee = order.consignee || {}; const pickup = order.pickup || {}; const kyc = order.__dashmeshKyc || {}
    return {
      AccountCode: settings.accountCode,
      ShipperName: text(pickup.name || pickup.warehouse_name), KYCType: text(kyc.type), KYCNo: text(kyc.number),
      ConsigneeName: text(consignee.name), GoodsType: settings.goodsType,
      ShipperPhoneNumber: text(pickup.phone), ConsigneeCountry: text(consignee.country_code || order.country_code).toUpperCase(),
      KYCImageBase64String: text(kyc.filedata),
    }
  }
  const sendDhlOtp = async (order) => request('/api/shipment/send-otp', { method: 'POST', body: otpPayload(order) })
  const verifyDhlOtp = async (order, otp) => request('/api/shipment/verify-otp', { method: 'POST', body: { ...otpPayload(order), OTP: text(otp) } })
  const createShipment = async (order, service = settings.defaultService) => {
    const missing = validateDashmeshOrder(order, service)
    if (missing.length) throw Object.assign(new Error(`Missing Dashmesh fields: ${missing.join(', ')}`), { statusCode: 400, missingFields: missing })
    const consignee = order.consignee || {}; const pickup = order.pickup || {}; const kyc = order.__dashmeshKyc || {}
    const weightKg = number(order.package_weight) / 1000
    const totalQuantity = Math.max(1, (order.order_items || []).reduce((sum, item) => sum + Math.max(1, number(item.qty || item.quantity) || 1), 0))
    const payload = {
      AccountCode: settings.accountCode,
      Sender: {
        SenderName: text(pickup.warehouse_name || pickup.name), SenderContactPerson: text(pickup.name || pickup.contactName),
        SenderAddressLine1: text(pickup.address || pickup.address_line_1), SenderAddressLine2: text(pickup.address_line_2 || pickup.locality),
        SenderAddressLine3: text(pickup.address_line_3), SenderPincode: text(pickup.pincode), SenderCity: text(pickup.city),
        SenderState: text(pickup.state), SenderTelephone: text(pickup.phone), SenderEmailId: text(pickup.email || order.__seller?.email),
        KYCType: text(kyc.type), KYCNo: text(kyc.number),
      },
      Receiver: {
        ReceiverType: text(consignee.receiver_type || 'Individual'), ReceiverName: text(consignee.name),
        ReceiverContactPerson: text(consignee.name), ReceiverAddressLine1: text(consignee.address_line_1 || consignee.address),
        ReceiverAddressLine2: text(consignee.address_line_2 || consignee.address_2), ReceiverAddressLine3: text(consignee.address_line_3),
        ReceiverZipcode: text(consignee.pincode), ReceiverCity: text(consignee.city), ReceiverState: text(consignee.state),
        ReceiverCountry: text(consignee.country_code || order.country_code).toUpperCase(), ReceiverTelephone: text(consignee.phone),
        ReceiverEmailid: text(consignee.email), VatId: text(consignee.vat_id),
      },
      ServiceDetails: { Service: text(service), GoodsType: settings.goodsType, PackageType: settings.packageType },
      PackageDetails: { PackageDetail: [{ Length: number(order.package_length), Width: number(order.package_breadth), Height: number(order.package_height), ActualWeight: weightKg }] },
      AdditionalDetails: {
        ProductDetails: (order.order_items || []).map((item, index) => {
          const quantity = Math.max(1, number(item.qty || item.quantity) || 1)
          return {
            BoxNo: text(item.box_no || 1), Description: text(item.name || item.product_name), HSNCode: text(item.hsn || item.hsn_code),
            HTSCode: text(item.hts || item.hts_code), UnitType: text(item.unit_type || 'PCS'), Qty: quantity,
            UnitRate: number(item.price || item.unit_rate), ShipPieceIGST: number(item.igst || item.tax),
            PieceWt: number(item.weight) || Number((weightKg / totalQuantity).toFixed(3)), ItemNo: index + 1,
          }
        }),
        InvoiceCurrency: text(order.currency || settings.currencyCode), InvoiceNo: text(order.invoice_no || order.order_number),
        InvoiceDate: text(order.invoice_date || dateOnly()), TermsOfSale: settings.termsOfSale,
        ReasonForExport: text(order.reason_for_export || settings.reasonForExport), FreightCharge: number(order.freight_charges),
        InsuranceCharge: number(order.insurance_charges), CSB_Type: settings.csbType,
        CustomerRefNo: text(order.order_number), DeliveryConfirmation: text(order.delivery_confirmation || 'No'),
        DutyTax: settings.dutyTax, DutiesAccountNo: text(order.duties_account_no), TransactionId: text(order.transaction_id || order.order_number),
        ShipperImage: text(kyc.shipperImage), ShipperKYC: text(kyc.filedata), FileName: text(kyc.filename || 'kyc-document.pdf'),
      },
    }
    const data = await request('/api/shipment/create', { method: 'POST', body: payload, timeout: 120_000 })
    const result = data?.Data || {}
    const awb = text(result.AwbNo || result.Awbno || result.TrackingNumbers?.[0]?.TrackingNo)
    if (!awb) throw Object.assign(new Error('Dashmesh accepted the shipment request but did not return an AWB. No PunjabShip order was saved.'), { statusCode: 502, providerResponse: data })
    return {
      data, awb, destination: text(result.Destination), chargeableWeight: number(result.ChargeableWeight), totalCharges: number(result.TotalCharges),
      trackingNumber: text(result.TrackingNumbers?.[0]?.TrackingNo), labelUrl: text(result.TrackingNumbers?.[0]?.LabelUrl || result.Airwaybill?.AirwaybillUrl),
      invoiceUrl: text(result.TrackingNumbers?.[0]?.InvoiceUrl || result.Airwaybill?.CustomInvoiceUrl),
      payload: { ...payload, AdditionalDetails: { ...payload.AdditionalDetails, ShipperImage: '[redacted]', ShipperKYC: '[redacted]' } },
    }
  }
  const track = async (awb) => request(`/api/tracking/${encodeURIComponent(text(awb))}`)

  return {
    isConfigured: configured, isBookingReady: configured, configure, login, listServices, listCountries,
    sendDhlOtp, verifyDhlOtp, createShipment, track,
    get apiBaseUrl() { return settings.baseUrl },
    get defaults() { return { accountCodeConfigured: Boolean(settings.accountCode), defaultService: settings.defaultService, goodsType: settings.goodsType, packageType: settings.packageType, currencyCode: settings.currencyCode, termsOfSale: settings.termsOfSale, reasonForExport: settings.reasonForExport, dutyTax: settings.dutyTax, csbType: settings.csbType } },
  }
}
