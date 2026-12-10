import { describe, expect, it } from 'vitest'
import { shareCard, sharePreview } from './preview'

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

  it('builds the preview image: real cards from a deck, headed snippets from notes', () => {
    const d = shareCard('deck', 'Midterm', { deck: { course: 'ACC 100', description: 'Ch **1** to $x^2$' }, terms: [{ term: 'Accrual', definition: 'Revenue when **earned**' }], questions: [{ prompt: 'What is [GAAP](http://x)?' }] })
    expect(d).toMatchObject({ label: 'Deck · ACC 100', summary: 'Ch 1 to x^2', chips: ['1 term', '1 question'] })
    expect(d.samples).toEqual([{ head: 'Accrual', body: 'Revenue when earned' }, { head: 'Question', body: 'What is GAAP?' }])
    const n = shareCard('note', 'Guide', {
      notes: { course: 'CPS721', blocks: [{ type: 'part', title: 'NLU' }, { type: 'paragraph', text: 'Parsing' }, { type: 'paragraph', text: 'skipped, same heading' },
        { type: 'section', title: 'Planning', blocks: [{ type: 'list', items: ['a', 'b'] }] }, { type: 'keyterms', items: [{ term: 'Fluent', definition: 'Changes' }, { term: 'No room', definition: '' }] }] },
      deck: { terms: [{}, {}] },
    })
    expect(n.samples).toEqual([{ head: 'NLU', body: 'Parsing' }, { head: 'Planning', body: 'a; b' }, { head: 'Fluent', body: 'Changes' }])
    expect(n.chips).toEqual(['With a deck: 2 terms'])
    expect(shareCard('note', '', 'junk').samples).toEqual([])
  })
})

