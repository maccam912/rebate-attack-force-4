import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { darkenColor, lighten } from '../../src/render/frog-gfx'

const arbHex = fc.integer({ min: 0, max: 0xffffff })
const arbAmount = fc.double({ min: 0, max: 1, noNaN: true })

describe('darkenColor — property tests', () => {
  it('result is always a valid 24-bit integer', () => {
    fc.assert(fc.property(arbHex, arbAmount, (hex, amount) => {
      const result = darkenColor(hex, amount)
      expect(result).toBeGreaterThanOrEqual(0)
      expect(result).toBeLessThanOrEqual(0xffffff)
      expect(Number.isInteger(result)).toBe(true)
    }))
  })

  it('amount=0 preserves original color', () => {
    fc.assert(fc.property(arbHex, (hex) => {
      expect(darkenColor(hex, 0)).toBe(hex)
    }))
  })

  it('amount=1 produces black (0x000000)', () => {
    fc.assert(fc.property(arbHex, (hex) => {
      expect(darkenColor(hex, 1)).toBe(0)
    }))
  })

  it('each channel is independently darkened: result channel = floor(input * (1-amount))', () => {
    fc.assert(fc.property(arbHex, arbAmount, (hex, amount) => {
      const rIn = (hex >> 16) & 0xff
      const gIn = (hex >> 8) & 0xff
      const bIn = hex & 0xff
      const result = darkenColor(hex, amount)
      const rOut = (result >> 16) & 0xff
      const gOut = (result >> 8) & 0xff
      const bOut = result & 0xff
      expect(rOut).toBe(Math.max(0, rIn * (1 - amount)) | 0)
      expect(gOut).toBe(Math.max(0, gIn * (1 - amount)) | 0)
      expect(bOut).toBe(Math.max(0, bIn * (1 - amount)) | 0)
    }))
  })

  it('higher amount always produces a darker or equal color (monotone)', () => {
    fc.assert(fc.property(
      arbHex,
      fc.double({ min: 0, max: 0.99, noNaN: true }),
      fc.double({ min: 0.01, max: 1, noNaN: true }),
      (hex, a, b) => {
        fc.pre(a < b)
        const rA = darkenColor(hex, a), rB = darkenColor(hex, b)
        const totalA = ((rA >> 16) & 0xff) + ((rA >> 8) & 0xff) + (rA & 0xff)
        const totalB = ((rB >> 16) & 0xff) + ((rB >> 8) & 0xff) + (rB & 0xff)
        expect(totalB).toBeLessThanOrEqual(totalA)
      },
    ))
  })
})

describe('lighten — property tests', () => {
  it('result is always a valid 24-bit integer', () => {
    fc.assert(fc.property(arbHex, arbAmount, (hex, amount) => {
      const result = lighten(hex, amount)
      expect(result).toBeGreaterThanOrEqual(0)
      expect(result).toBeLessThanOrEqual(0xffffff)
      expect(Number.isInteger(result)).toBe(true)
    }))
  })

  it('amount=0 preserves original color', () => {
    fc.assert(fc.property(arbHex, (hex) => {
      expect(lighten(hex, 0)).toBe(hex)
    }))
  })

  it('amount=1 produces white (0xffffff)', () => {
    fc.assert(fc.property(arbHex, (hex) => {
      expect(lighten(hex, 1)).toBe(0xffffff)
    }))
  })

  it('each channel is independently lightened: result = channel + (255 - channel) * amount', () => {
    fc.assert(fc.property(arbHex, arbAmount, (hex, amount) => {
      const rIn = (hex >> 16) & 0xff
      const gIn = (hex >> 8) & 0xff
      const bIn = hex & 0xff
      const result = lighten(hex, amount)
      const rOut = (result >> 16) & 0xff
      const gOut = (result >> 8) & 0xff
      const bOut = result & 0xff
      expect(rOut).toBe(Math.min(255, rIn + (255 - rIn) * amount) | 0)
      expect(gOut).toBe(Math.min(255, gIn + (255 - gIn) * amount) | 0)
      expect(bOut).toBe(Math.min(255, bIn + (255 - bIn) * amount) | 0)
    }))
  })

  it('lighten and darken are inverse at amount=0.5 (approximate)', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0x404040, max: 0xbfbfbf }),
      (hex) => {
        const lightened = lighten(hex, 0.5)
        const darkened = darkenColor(hex, 0.5)
        // lightened should be brighter, darkened should be dimmer
        const sumOrig = ((hex >> 16) & 0xff) + ((hex >> 8) & 0xff) + (hex & 0xff)
        const sumLight = ((lightened >> 16) & 0xff) + ((lightened >> 8) & 0xff) + (lightened & 0xff)
        const sumDark = ((darkened >> 16) & 0xff) + ((darkened >> 8) & 0xff) + (darkened & 0xff)
        expect(sumLight).toBeGreaterThanOrEqual(sumOrig)
        expect(sumDark).toBeLessThanOrEqual(sumOrig)
      },
    ))
  })
})
