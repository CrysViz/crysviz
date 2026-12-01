// The Files table's body (#objectTable tbody), found once at start-up. The
// Files window adopts the table (moving it keeps the element), and while that
// window is closed it is out of the document: a document query then found
// nothing, so a structure loaded meanwhile was never selected, and code adding
// a row failed. Every look-up of the rows goes through here.

const tbody = typeof document === 'undefined'
  ? null
  : /** @type {HTMLTableSectionElement | null} */ (document.querySelector('#objectTable tbody'));

/** The Files table's body, in the document or not (its window closed). */
export function filesTableBody() {
  if (tbody) return tbody;
  return typeof document === 'undefined'
    ? null
    : /** @type {HTMLTableSectionElement | null} */ (document.querySelector('#objectTable tbody'));
}

/** The Files table's rows, in order (a row's index is its container's). */
export function filesTableRows() {
  const body = filesTableBody();
  return body ? /** @type {HTMLTableRowElement[]} */ ([...body.querySelectorAll('tr')]) : [];
}
