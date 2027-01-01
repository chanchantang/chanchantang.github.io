/** The buttons beside the skills. Each marks the skills that were used in one job or project; pressing it again clears them. */
export function markSkills(box: Element): void {
  const buttons = [...box.querySelectorAll<HTMLButtonElement>('[data-used]')],
    skills = [...box.querySelectorAll<HTMLElement>('[data-at]')];
  // said from inside the window: while it is open, screen readers hear nothing from the page behind it
  const status = box.querySelector('[role=status]')!;
  for (const b of buttons)
    b.addEventListener('click', () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      for (const other of buttons) other.setAttribute('aria-pressed', String(on && other === b));
      for (const s of skills) s.classList.toggle('used', on && s.dataset.at!.split('|').includes(b.dataset.used!));
      const names = skills.filter((s) => s.classList.contains('used')).map((s) => s.textContent.trim());
      status.textContent = on ? `${b.dataset.used!}: ${names.join(', ')}` : '';
    });
}
