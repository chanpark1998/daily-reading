// Groups of books, used for colours on the map and for milestones.

export const GROUPS = [
  { id: 'gospels', name: 'Gospels', books: ['MAT', 'MRK', 'LUK', 'JHN'], color: '#8c1c2b' },
  { id: 'acts', name: 'Acts', books: ['ACT'], color: '#b4652a' },
  { id: 'paul', name: "Paul's letters", books: ['ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM'], color: '#2f6f8f' },
  { id: 'general', name: 'General letters', books: ['HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD'], color: '#4f7a3a' },
  { id: 'rev', name: 'Revelation', books: ['REV'], color: '#6b4c8a' },
  { id: 'ot', name: 'Old Testament', books: [], color: '#7a6f5f' },
];

export function groupOf(bookId) {
  return GROUPS.find((g) => g.books.includes(bookId)) ?? GROUPS[GROUPS.length - 1];
}
