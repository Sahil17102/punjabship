import {
  AddIcon,
  CheckIcon,
  DeleteIcon,
  EditIcon,
  SearchIcon,
} from '@chakra-ui/icons'
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerHeader,
  DrawerOverlay,
  Flex,
  FormControl,
  FormLabel,
  Grid,
  GridItem,
  HStack,
  IconButton,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Select,
  SimpleGrid,
  Spinner,
  Stat,
  StatLabel,
  StatNumber,
  Switch,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tooltip,
  Tr,
  useDisclosure,
  useToast,
  VStack,
} from '@chakra-ui/react'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import { COUNTRY_OPTIONS } from 'constants/countries'
import {
  createManualCourier,
  getManualCourier,
  getManualCourierPostalOptions,
  getManualCouriers,
  importManualCourierPincodes,
  removeManualCourierPincode,
  replaceManualCourierPincodes,
  updateManualCourier,
} from 'services/manualCourier.service'

const emptyForm = {
  code: '',
  displayName: '',
  supportsB2c: true,
  supportsB2b: false,
  supportsPrepaid: true,
  supportsCod: true,
  minWeightKg: '0.5',
  maxWeightKg: '30',
  isEnabled: true,
  postalCodes: [],
}

const postalKey = (item) =>
  `${String(item.countryCode || item.country || '').toUpperCase()}::${String(item.pincode || '')
    .replace(/\s+/g, '')
    .toUpperCase()}`

const Metric = ({ label, value }) => (
  <Stat border="1px solid" borderColor="gray.200" bg="white" p={4} borderRadius="md">
    <StatLabel color="gray.500" fontSize="sm">
      {label}
    </StatLabel>
    <StatNumber fontSize="2xl">{value}</StatNumber>
  </Stat>
)

export default function ManualCouriers() {
  const toast = useToast()
  const editor = useDisclosure()
  const detailDrawer = useDisclosure()
  const fileRef = useRef()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [editing, setEditing] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [coveragePage, setCoveragePage] = useState(1)
  const [coverageSearch, setCoverageSearch] = useState('')
  const [detailCountry, setDetailCountry] = useState('India')
  const [form, setForm] = useState(emptyForm)
  const [coverageCountry, setCoverageCountry] = useState('India')
  const [postalSearch, setPostalSearch] = useState('')
  const [postalPage, setPostalPage] = useState(1)
  const [coverageTouched, setCoverageTouched] = useState(false)
  const [importMode, setImportMode] = useState('append')

  const { data: postalOptions = { data: [], total: 0, totalPages: 1 }, isFetching: postalLoading } = useQuery({
    queryKey: ['manual-courier-postal-options', coverageCountry, postalSearch, postalPage],
    queryFn: () => getManualCourierPostalOptions({
      country: coverageCountry,
      search: postalSearch,
      page: postalPage,
      limit: 50,
    }),
    enabled: editor.isOpen && Boolean(coverageCountry),
    staleTime: 5 * 60 * 1000,
  })

  const selectedPostalKeys = useMemo(
    () => new Set((form.postalCodes || []).map(postalKey)),
    [form.postalCodes],
  )

  const togglePostalCode = (location, checked) => {
    const normalized = {
      country: location.country || coverageCountry,
      countryCode: location.countryCode,
      pincode: String(location.pincode || '').trim().toUpperCase(),
      city: location.city || '',
      state: location.state || '',
    }
    const key = postalKey(normalized)
    setCoverageTouched(true)
    setForm((current) => ({
      ...current,
      postalCodes: checked
        ? [...(current.postalCodes || []).filter((item) => postalKey(item) !== key), normalized]
        : (current.postalCodes || []).filter((item) => postalKey(item) !== key),
    }))
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await getManualCouriers())
    } catch (error) {
      toast({
        title: 'Could not load manual couriers',
        description: error?.response?.data?.message,
        status: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        const matchesSearch = `${row.displayName} ${row.code} ${row.courierId}`
          .toLowerCase()
          .includes(search.toLowerCase())
        const matchesStatus =
          !status || (status === 'active' ? row.isEnabled : !row.isEnabled)
        return matchesSearch && matchesStatus
      }),
    [rows, search, status],
  )

  const totals = useMemo(
    () => ({
      active: rows.filter((row) => row.isEnabled).length,
      coverage: rows.reduce((sum, row) => sum + Number(row.pincodeCount || 0), 0),
      shipments: rows.reduce((sum, row) => sum + Number(row.shipmentCount || 0), 0),
    }),
    [rows],
  )

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setCoverageCountry('India')
    setPostalSearch('')
    setPostalPage(1)
    setCoverageTouched(false)
    editor.onOpen()
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({
      ...emptyForm,
      ...row,
      minWeightKg: String(row.minWeightKg),
      maxWeightKg: String(row.maxWeightKg),
      postalCodes: Array.isArray(row.postalCodes) ? row.postalCodes : [],
    })
    setCoverageCountry(row.coverageCountries?.[0] || 'India')
    setPostalSearch('')
    setPostalPage(1)
    setCoverageTouched(false)
    editor.onOpen()
  }

  const openDetail = async (row) => {
    setDetail(null)
    setDetailLoading(true)
    setCoveragePage(1)
    setCoverageSearch('')
    const country = row.coverageCountries?.[0] || 'India'
    setDetailCountry(country)
    detailDrawer.onOpen()
    try {
      setDetail(await getManualCourier(row.id, { pincodePage: 1, pincodeLimit: 100, country }))
    } catch (error) {
      toast({ title: 'Could not load courier coverage', status: 'error' })
    } finally {
      setDetailLoading(false)
    }
  }

  const loadCoverage = async (page = coveragePage, search = coverageSearch, country = detailCountry) => {
    if (!detail?.id) return
    setDetailLoading(true)
    try {
      const next = await getManualCourier(detail.id, {
        pincodePage: page,
        pincodeLimit: 100,
        pincodeSearch: search.trim(),
        country,
      })
      setCoveragePage(page)
      setDetail(next)
    } catch (error) {
      toast({
        title: 'Could not load pincode coverage',
        description: error?.response?.data?.message,
        status: 'error',
      })
    } finally {
      setDetailLoading(false)
    }
  }

  const save = async () => {
    if (!form.displayName.trim() || !form.code.trim()) {
      toast({ title: 'Courier name and code are required', status: 'warning' })
      return
    }
    if (!form.supportsB2c && !form.supportsB2b) {
      toast({ title: 'Enable B2C, B2B, or both', status: 'warning' })
      return
    }
    if (!form.supportsPrepaid && !form.supportsCod) {
      toast({ title: 'Enable prepaid, COD, or both', status: 'warning' })
      return
    }
    if (!editing && !(form.postalCodes || []).length) {
      toast({ title: 'Select at least one country postal code', status: 'warning' })
      return
    }
    const payload = {
      ...form,
      minWeightKg: Number(form.minWeightKg),
      maxWeightKg: Number(form.maxWeightKg),
      postalCodes: form.postalCodes || [],
    }
    setSaving(true)
    try {
      if (editing) {
        await updateManualCourier(editing.id, payload)
        if (coverageTouched) {
          await replaceManualCourierPincodes(editing.id, payload.postalCodes)
        }
      } else {
        await createManualCourier(payload)
      }
      toast({ title: editing ? 'Courier updated' : 'Courier created', status: 'success' })
      editor.onClose()
      await load()
    } catch (error) {
      toast({
        title: 'Could not save courier',
        description: error?.response?.data?.message || error.message,
        status: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const uploadCsv = async (file) => {
    if (!detail || !file) return
    setSaving(true)
    try {
      const response = await importManualCourierPincodes(detail.id, file, importMode, detailCountry)
      toast({ title: response.message || 'Pincodes imported', status: 'success' })
      setCoveragePage(1)
      setCoverageSearch('')
      setDetail(await getManualCourier(detail.id, { pincodePage: 1, pincodeLimit: 100, country: detailCountry }))
      await load()
    } catch (error) {
      toast({
        title: 'Pincode import failed',
        description: error?.response?.data?.message,
        status: 'error',
      })
    } finally {
      setSaving(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <Flex direction="column" pt={{ base: '120px', md: '75px' }} gap={5}>
      <Flex justify="space-between" align={{ base: 'stretch', md: 'center' }} gap={3} wrap="wrap">
        <Box>
          <Text fontSize="2xl" fontWeight="700">
            Manual Courier Setup
          </Text>
          <Text color="gray.500" fontSize="sm">
            Manage commercial courier identities, serviceable pincodes, weight limits and payment support.
          </Text>
        </Box>
        <HStack>
          <Button as={RouterLink} to="/admin/manual-courier/shipments" variant="outline">
            Shipment operations
          </Button>
          <Button colorScheme="brand" leftIcon={<AddIcon />} onClick={openCreate}>
            Add courier
          </Button>
        </HStack>
      </Flex>

      <SimpleGrid columns={{ base: 1, md: 4 }} spacing={4}>
        <Metric label="Configured couriers" value={rows.length} />
        <Metric label="Active couriers" value={totals.active} />
        <Metric label="Pincode coverage" value={totals.coverage.toLocaleString('en-IN')} />
        <Metric label="Shipments booked" value={totals.shipments.toLocaleString('en-IN')} />
      </SimpleGrid>

      <Flex gap={3} direction={{ base: 'column', md: 'row' }}>
        <InputGroup maxW={{ md: '420px' }}>
          <InputLeftElement pointerEvents="none">
            <SearchIcon color="gray.400" />
          </InputLeftElement>
          <Input
            bg="white"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, code or courier ID"
          />
        </InputGroup>
        <Select
          bg="white"
          maxW={{ md: '190px' }}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </Select>
      </Flex>

      <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="md" overflowX="auto">
        {loading ? (
          <Flex p={12} justify="center">
            <Spinner />
          </Flex>
        ) : (
          <Table size="sm">
            <Thead bg="gray.50">
              <Tr>
                <Th>Courier</Th>
                <Th>Services</Th>
                <Th>Payments</Th>
                <Th>Weight</Th>
                <Th isNumeric>Pincodes</Th>
                <Th isNumeric>Shipments</Th>
                <Th>Status</Th>
                <Th textAlign="right">Actions</Th>
              </Tr>
            </Thead>
            <Tbody>
              {filtered.map((row) => (
                <Tr key={row.id}>
                  <Td>
                    <Text fontWeight="600">{row.displayName}</Text>
                    <Text color="gray.500" fontSize="xs">
                      {row.code} / ID {row.courierId}
                    </Text>
                  </Td>
                  <Td>
                    <HStack>
                      {row.supportsB2c && <Badge colorScheme="blue">B2C</Badge>}
                      {row.supportsB2b && <Badge colorScheme="purple">B2B</Badge>}
                    </HStack>
                  </Td>
                  <Td>
                    <HStack>
                      {row.supportsPrepaid && <Badge>Prepaid</Badge>}
                      {row.supportsCod && <Badge colorScheme="green">COD</Badge>}
                    </HStack>
                  </Td>
                  <Td>
                    {row.minWeightKg}-{row.maxWeightKg} kg
                  </Td>
                  <Td isNumeric>
                    <Button variant="link" size="sm" onClick={() => openDetail(row)}>
                      {Number(row.pincodeCount || 0).toLocaleString('en-IN')}
                    </Button>
                  </Td>
                  <Td isNumeric>{Number(row.shipmentCount || 0).toLocaleString('en-IN')}</Td>
                  <Td>
                    <Badge colorScheme={row.isEnabled ? 'green' : 'gray'}>
                      {row.isEnabled ? 'Active' : 'Inactive'}
                    </Badge>
                  </Td>
                  <Td>
                    <HStack justify="flex-end">
                      <Tooltip label="Edit courier">
                        <IconButton
                          aria-label="Edit courier"
                          size="sm"
                          icon={<EditIcon />}
                          onClick={() => openEdit(row)}
                        />
                      </Tooltip>
                      <Tooltip label="View pincode coverage">
                        <IconButton
                          aria-label="View pincode coverage"
                          size="sm"
                          icon={<SearchIcon />}
                          onClick={() => openDetail(row)}
                        />
                      </Tooltip>
                    </HStack>
                  </Td>
                </Tr>
              ))}
              {!filtered.length && (
                <Tr>
                  <Td colSpan={8} py={10} textAlign="center" color="gray.500">
                    No couriers match these filters.
                  </Td>
                </Tr>
              )}
            </Tbody>
          </Table>
        )}
      </Box>

      <Modal isOpen={editor.isOpen} onClose={editor.onClose} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{editing ? 'Edit manual courier' : 'Create manual courier'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Grid templateColumns={{ base: '1fr', md: '1fr 1fr' }} gap={4}>
              <FormControl isRequired>
                <FormLabel>Courier name</FormLabel>
                <Input
                  value={form.displayName}
                  onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                  placeholder="Northline Express"
                />
              </FormControl>
              <FormControl isRequired>
                <FormLabel>Internal code</FormLabel>
                <Input
                  value={form.code}
                  onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })}
                  placeholder="NORTHLINE"
                />
              </FormControl>
              <FormControl isRequired>
                <FormLabel>Minimum weight (kg)</FormLabel>
                <Input
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={form.minWeightKg}
                  onChange={(event) => setForm({ ...form, minWeightKg: event.target.value })}
                />
              </FormControl>
              <FormControl isRequired>
                <FormLabel>Maximum weight (kg)</FormLabel>
                <Input
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={form.maxWeightKg}
                  onChange={(event) => setForm({ ...form, maxWeightKg: event.target.value })}
                />
              </FormControl>
              <GridItem colSpan={{ base: 1, md: 2 }}>
                <FormLabel mb={2}>Shipment types</FormLabel>
                <HStack spacing={6}>
                  <Checkbox
                    isChecked={form.supportsB2c}
                    onChange={(event) => setForm({ ...form, supportsB2c: event.target.checked })}
                  >
                    B2C
                  </Checkbox>
                  <Checkbox
                    isChecked={form.supportsB2b}
                    onChange={(event) => setForm({ ...form, supportsB2b: event.target.checked })}
                  >
                    B2B
                  </Checkbox>
                </HStack>
              </GridItem>
              <GridItem colSpan={{ base: 1, md: 2 }}>
                <FormLabel mb={2}>Payment support</FormLabel>
                <HStack spacing={6}>
                  <Checkbox
                    isChecked={form.supportsPrepaid}
                    onChange={(event) =>
                      setForm({ ...form, supportsPrepaid: event.target.checked })
                    }
                  >
                    Prepaid
                  </Checkbox>
                  <Checkbox
                    isChecked={form.supportsCod}
                    onChange={(event) => setForm({ ...form, supportsCod: event.target.checked })}
                  >
                    COD
                  </Checkbox>
                </HStack>
              </GridItem>
              <GridItem colSpan={{ base: 1, md: 2 }}>
                <VStack align="stretch" spacing={3} border="1px solid" borderColor="gray.200" borderRadius="md" p={4}>
                  <Box>
                    <Text fontWeight="700">Country and postal-code coverage</Text>
                    <Text color="gray.500" fontSize="sm">
                      Select a country first, then tick only the postal codes this courier serves.
                    </Text>
                  </Box>
                  <FormControl isRequired>
                    <FormLabel>Country to browse</FormLabel>
                    <Select
                      value={coverageCountry}
                      onChange={(event) => {
                        setCoverageCountry(event.target.value)
                        setPostalSearch('')
                        setPostalPage(1)
                      }}
                    >
                      {COUNTRY_OPTIONS.map((country) => (
                        <option key={country.value} value={country.value}>{country.label}</option>
                      ))}
                    </Select>
                  </FormControl>
                  <Input
                    value={postalSearch}
                    onChange={(event) => {
                      setPostalSearch(event.target.value)
                      setPostalPage(1)
                    }}
                    placeholder="Search postal code, city or state"
                  />
                  <Text fontSize="sm" fontWeight="600">
                    {(form.postalCodes || []).length} postal codes selected across{' '}
                    {new Set((form.postalCodes || []).map((item) => item.country)).size} countries
                  </Text>
                  <Box border="1px solid" borderColor="gray.200" borderRadius="md" maxH="260px" overflowY="auto">
                    {postalLoading ? (
                      <Flex justify="center" p={6}><Spinner /></Flex>
                    ) : postalOptions.data?.length ? (
                      postalOptions.data.map((location) => (
                        <Checkbox
                          key={postalKey(location)}
                          display="flex"
                          width="100%"
                          px={3}
                          py={2}
                          borderBottom="1px solid"
                          borderColor="gray.100"
                          isChecked={selectedPostalKeys.has(postalKey(location))}
                          onChange={(event) => togglePostalCode(location, event.target.checked)}
                        >
                          <Text as="span" fontFamily="mono" fontWeight="700">{location.pincode}</Text>
                          <Text as="span" color="gray.600">
                            {' '}— {[location.city, location.state, location.country].filter(Boolean).join(', ')}
                          </Text>
                        </Checkbox>
                      ))
                    ) : (
                      <Text p={5} color="gray.500">No postal codes found for this country/search.</Text>
                    )}
                  </Box>
                  <Flex justify="space-between" align="center">
                    <Button size="sm" isDisabled={postalPage <= 1} onClick={() => setPostalPage((page) => Math.max(1, page - 1))}>
                      Previous
                    </Button>
                    <Text fontSize="sm">Page {postalPage} of {postalOptions.totalPages || 1}</Text>
                    <Button size="sm" isDisabled={postalPage >= Number(postalOptions.totalPages || 1)} onClick={() => setPostalPage((page) => page + 1)}>
                      Next
                    </Button>
                  </Flex>
                </VStack>
              </GridItem>
              <GridItem colSpan={{ base: 1, md: 2 }}>
                <Flex justify="space-between" align="center">
                  <Text fontWeight="600">Courier active</Text>
                  <Switch
                    colorScheme="green"
                    isChecked={form.isEnabled}
                    onChange={(event) => setForm({ ...form, isEnabled: event.target.checked })}
                  />
                </Flex>
              </GridItem>
            </Grid>
          </ModalBody>
          <ModalFooter gap={2}>
            <Button variant="ghost" onClick={editor.onClose}>
              Cancel
            </Button>
            <Button colorScheme="brand" isLoading={saving} leftIcon={<CheckIcon />} onClick={save}>
              Save courier
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Drawer isOpen={detailDrawer.isOpen} onClose={detailDrawer.onClose} size="md">
        <DrawerOverlay />
        <DrawerContent>
          <DrawerCloseButton />
          <DrawerHeader>Country and postal-code coverage</DrawerHeader>
          <DrawerBody>
            {detailLoading ? (
              <Spinner />
            ) : detail ? (
              <VStack align="stretch" spacing={5}>
                <Box>
                  <Text fontWeight="700" fontSize="lg">
                    {detail.displayName}
                  </Text>
                  <Text color="gray.500" fontSize="sm">
                    Manual courier booking is offered only for the configured destination country and postal code.
                  </Text>
                </Box>
                <Divider />
                <FormControl>
                  <FormLabel>Country to view</FormLabel>
                  <Select
                    value={detailCountry}
                    onChange={(event) => {
                      const country = event.target.value
                      setDetailCountry(country)
                      setCoveragePage(1)
                      setCoverageSearch('')
                      loadCoverage(1, '', country)
                    }}
                  >
                    {(detail.coverageCountries || ['India']).map((country) => (
                      <option key={country} value={country}>{country}</option>
                    ))}
                  </Select>
                </FormControl>
                <InputGroup>
                  <InputLeftElement pointerEvents="none">
                    <SearchIcon color="gray.400" />
                  </InputLeftElement>
                  <Input
                    value={coverageSearch}
                    onChange={(event) => setCoverageSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') loadCoverage(1, coverageSearch)
                    }}
                    placeholder="Search postal code, city or state"
                  />
                  <InputRightElement>
                    <IconButton
                      aria-label="Search pincode"
                      icon={<SearchIcon />}
                      size="sm"
                      variant="ghost"
                      onClick={() => loadCoverage(1, coverageSearch)}
                    />
                  </InputRightElement>
                </InputGroup>
                <Box>
                  <FormLabel>Import {detailCountry} postal codes (CSV)</FormLabel>
                  <HStack align="stretch">
                    <Select
                      maxW="130px"
                      value={importMode}
                      onChange={(event) => setImportMode(event.target.value)}
                    >
                      <option value="append">Append</option>
                      <option value="replace">Replace</option>
                    </Select>
                    <Input
                      ref={fileRef}
                      type="file"
                      accept=".csv,text/csv"
                      p={1}
                      onChange={(event) => uploadCsv(event.target.files?.[0])}
                    />
                  </HStack>
                </Box>
                <Text fontSize="sm" fontWeight="600">
                  {Number(detail.pincodeTotal || 0).toLocaleString('en-IN')} serviceable postal codes in {detailCountry}
                </Text>
                <Box border="1px solid" borderColor="gray.200" borderRadius="md" maxH="55vh" overflowY="auto">
                  {detail.pincodes.map((entry) => (
                    <Flex
                      key={entry.id}
                      px={3}
                      py={2}
                      align="center"
                      justify="space-between"
                      borderBottom="1px solid"
                      borderColor="gray.100"
                    >
                      <Box>
                        <Text fontFamily="mono" fontWeight="600">{entry.pincode}</Text>
                        <Text fontSize="xs" color="gray.500">
                          {[entry.city, entry.state, entry.country].filter(Boolean).join(', ')}
                        </Text>
                      </Box>
                      <Tooltip label="Remove pincode">
                        <IconButton
                          aria-label="Remove pincode"
                          size="xs"
                          variant="ghost"
                          colorScheme="red"
                          icon={<DeleteIcon />}
                          onClick={async () => {
                            await removeManualCourierPincode(detail.id, entry)
                            await loadCoverage(coveragePage, coverageSearch)
                            await load()
                          }}
                        />
                      </Tooltip>
                    </Flex>
                  ))}
                  {!detail.pincodes.length && (
                    <Text p={6} color="gray.500" textAlign="center">
                      No serviceable pincodes configured.
                    </Text>
                  )}
                </Box>
                <Flex justify="space-between" align="center">
                  <Button
                    size="sm"
                    isDisabled={coveragePage <= 1}
                    onClick={() => loadCoverage(coveragePage - 1, coverageSearch)}
                  >
                    Previous
                  </Button>
                  <Text fontSize="sm">
                    Page {coveragePage} of {Math.max(1, Number(detail.pincodeTotalPages || 1))}
                  </Text>
                  <Button
                    size="sm"
                    isDisabled={coveragePage >= Number(detail.pincodeTotalPages || 1)}
                    onClick={() => loadCoverage(coveragePage + 1, coverageSearch)}
                  >
                    Next
                  </Button>
                </Flex>
              </VStack>
            ) : null}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </Flex>
  )
}
