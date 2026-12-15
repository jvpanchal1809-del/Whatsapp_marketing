/**
 * Strict Phone Number Validator for India, USA/Canada, and International (E.164).
 * Rejects random keyboard-mashed digits, repeating patterns, sequential dummy numbers,
 * invalid country/area prefixes, and malformed inputs.
 */

const COUNTRY_RULES = [
  { code: '91', name: 'India', regex: /^[6-9]\d{9}$/ },
  { code: '1', name: 'USA/Canada', regex: /^[2-9]\d{2}[2-9]\d{6}$/ },
  { code: '44', name: 'UK', regex: /^[12378]\d{8,9}$/ },
  { code: '971', name: 'UAE', regex: /^[2-9]\d{8}$/ },
  { code: '966', name: 'Saudi Arabia', regex: /^[15]\d{8}$/ },
  { code: '61', name: 'Australia', regex: /^[23478]\d{8}$/ },
  { code: '65', name: 'Singapore', regex: /^[3689]\d{7}$/ },
  { code: '49', name: 'Germany', regex: /^[1-9]\d{9,10}$/ },
  { code: '33', name: 'France', regex: /^[1-9]\d{8}$/ },
  { code: '81', name: 'Japan', regex: /^[1-9]\d{8,9}$/ },
  { code: '86', name: 'China', regex: /^1[3-9]\d{9}$/ },
  { code: '60', name: 'Malaysia', regex: /^(1\d{8,9}|[3-9]\d{7,8})$/ },
  { code: '92', name: 'Pakistan', regex: /^3\d{9}$/ },
  { code: '880', name: 'Bangladesh', regex: /^1\d{9}$/ },
  { code: '977', name: 'Nepal', regex: /^(9\d{9}|[1-8]\d{7})$/ },
  { code: '94', name: 'Sri Lanka', regex: /^[1-9]\d{8}$/ },
]

function hasSequentialRun(digits, minRun = 6) {
  const asc = '0123456789'
  const desc = '9876543210'
  for (let i = 0; i <= digits.length - minRun; i += 1) {
    const slice = digits.slice(i, i + minRun)
    if (asc.includes(slice) || desc.includes(slice)) {
      return true
    }
  }
  return false
}

export function isFakePhonePattern(nationalDigits) {
  if (!nationalDigits || nationalDigits.length < 6) return true
  if (/^(\d)\1+$/.test(nationalDigits)) return true
  if (/(\d)\1{5,}/.test(nationalDigits)) return true
  if (/^(\d{2})\1{3,}$/.test(nationalDigits)) return true
  if (/^(\d{3})\1{2,}\d?$/.test(nationalDigits)) return true
  if (hasSequentialRun(nationalDigits, 7)) return true
  if (new Set(nationalDigits).size <= 2) return true
  return false
}

function isInvalidUsNanp(nationalDigits) {
  const area = nationalDigits.slice(0, 3)
  const exchange = nationalDigits.slice(3, 6)
  if (area[1] === '1' && area[2] === '1') return true
  if (exchange[1] === '1' && exchange[2] === '1') return true
  if (area === '555' || exchange === '555') return true
  return false
}

export function validatePhoneNumber(rawInput) {
  const trimmed = String(rawInput || '').trim()
  if (!trimmed) {
    return { valid: false, error: 'Please enter your WhatsApp or phone number.' }
  }

  if (/[a-zA-Z]/.test(trimmed)) {
    return { valid: false, error: 'Phone number cannot contain letters. Example: +91 98250 12345 or +1 415 867 5309' }
  }

  if (/[^0-9+\s\-().]/.test(trimmed)) {
    return { valid: false, error: 'Please enter digits with an optional country code (e.g., +91 98250 12345 or +1 415 867 5309).' }
  }

  let compact = trimmed.replace(/[\s\-().]/g, '')
  if (compact.startsWith('00')) {
    compact = `+${compact.slice(2)}`
  }

  if ((compact.match(/\+/g) || []).length > 1 || (compact.includes('+') && !compact.startsWith('+'))) {
    return { valid: false, error: 'Only one "+" sign is allowed at the start of the country code.' }
  }

  const hasPlus = compact.startsWith('+')
  const digits = hasPlus ? compact.slice(1) : compact

  if (!/^\d+$/.test(digits)) {
    return { valid: false, error: 'Please enter a valid numeric phone number.' }
  }

  // Case 1: Plain Indian 10-digit mobile (6-9 start) or 0 + 10-digit Indian mobile
  if (!hasPlus) {
    if (digits.length === 10) {
      if (/^[6-9]\d{9}$/.test(digits)) {
        if (isFakePhonePattern(digits)) {
          return { valid: false, error: 'Please enter a real active mobile number (test or repeated digits are not accepted).' }
        }
        return { valid: true, normalized: `+91${digits}`, country: 'India' }
      }
      return {
        valid: false,
        error: 'Indian numbers must be 10 digits starting with 6–9. For USA or other countries, please include the country code (e.g., +1 415 867 5309 or +44 7911 123456).',
      }
    }

    if (digits.length === 11 && digits.startsWith('0')) {
      const national = digits.slice(1)
      if (!/^[6-9]\d{9}$/.test(national) || isFakePhonePattern(national)) {
        return { valid: false, error: 'Please enter a valid 10-digit Indian mobile number (starting with 6–9).' }
      }
      return { valid: true, normalized: `+91${national}`, country: 'India' }
    }

    if (digits.length === 12 && digits.startsWith('91')) {
      const national = digits.slice(2)
      if (!/^[6-9]\d{9}$/.test(national) || isFakePhonePattern(national)) {
        return { valid: false, error: 'Please enter a valid 10-digit Indian mobile number after 91.' }
      }
      return { valid: true, normalized: `+91${national}`, country: 'India' }
    }

    if (digits.length === 11 && digits.startsWith('1')) {
      const national = digits.slice(1)
      if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(national) || isInvalidUsNanp(national) || isFakePhonePattern(national)) {
        return { valid: false, error: 'Please enter a valid USA/Canada 10-digit number after +1.' }
      }
      return { valid: true, normalized: `+1${national}`, country: 'USA/Canada' }
    }

    return {
      valid: false,
      error: 'Please enter a valid 10-digit Indian number, or include "+" country code for international numbers (e.g., +1 415 867 5309).',
    }
  }

  // Case 2: Explicit +<CountryCode><Number> (E.164: 8 to 15 digits total)
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) {
    return { valid: false, error: 'International phone numbers must be 8–15 digits with a valid country code (e.g., +91..., +1..., +44...).' }
  }

  const matchedRule = COUNTRY_RULES.find((rule) => digits.startsWith(rule.code))
  if (matchedRule) {
    const national = digits.slice(matchedRule.code.length)
    if (!matchedRule.regex.test(national)) {
      return {
        valid: false,
        error: `Please enter a valid ${matchedRule.name} (+${matchedRule.code}) phone number.`,
      }
    }
    if (matchedRule.code === '1' && isInvalidUsNanp(national)) {
      return { valid: false, error: 'Please enter a real USA/Canada (+1) area and phone number.' }
    }
    if (isFakePhonePattern(national)) {
      return { valid: false, error: 'Please enter a real active phone number (repeated or sequential numbers are not accepted).' }
    }
    return { valid: true, normalized: `+${digits}`, country: matchedRule.name }
  }

  // Generic E.164 fallback for remaining ITU country codes (reject 999 / fake patterns)
  if (digits.startsWith('999') || digits.length < 9) {
    return { valid: false, error: 'Please enter a valid international phone number with country code.' }
  }

  const tail = digits.slice(2)
  if (isFakePhonePattern(tail)) {
    return { valid: false, error: 'Please enter a real active phone number (repeated or sequential numbers are not accepted).' }
  }

  return { valid: true, normalized: `+${digits}`, country: 'International' }
}
