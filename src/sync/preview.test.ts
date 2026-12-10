import { describe, expect, it } from 'vitest'
import { sharePreview } from './preview'

describe('share link previews', () => {
  it('describes a deck by its cards, course and description', () => {
    const p = sharePreview('deck', 'Midterm Review', {
      deck: { title: 'Midterm Review', course: 'ACC 100', description: 'Chapters 1 to 5' },
      terms: [{}, {}], questions: [{}],
    })
    expect(p).toEqual({ title: 'Midterm Review', description: 'Deck: 2 terms, 1 question · ACC 100 · Chapters 1 to 5' })
  })

  it('says when notes come with a deck', () => {
    const p = sharePreview('note', 'Week 3', { notes: { title: 'Week 3', course: 'BIO 101', unit: 'Cells', summary: 'Membranes\nand transport' }, deck: { terms: [{}], questions: [] } })
    expect(p.description).toBe('Notes with a deck (1 term) · BIO 101, Cells · Membranes and transport')
    expect(sharePreview('note', 'Week 3', { notes: {} }).description).toBe('Notes')
  })

  it('copes with a broken or hostile payload and keeps things short', () => {
    expect(sharePreview('deck', '', null)).toEqual({ title: 'Shared on Mneme', description: 'Deck: no cards yet' })
    const long = sharePreview('deck', 'x'.repeat(500), { deck: { description: 'y'.repeat(500) }, terms: 'nope' })
    expect(long.title.length).toBeLessThanOrEqual(90)
    expect(long.description.length).toBeLessThanOrEqual(200)
    expect(sharePreview('sheet', 'Page', {}).description).toBe('A page shared from Mneme')
  })
})
