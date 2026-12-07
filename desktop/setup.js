const form = document.getElementById('setupForm')
const button = document.getElementById('submit')
const feedback = document.getElementById('feedback')

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (!form.reportValidity()) return
  const values = Object.fromEntries(new FormData(form))
  if (values.password !== values.confirmation) {
    feedback.textContent = 'The passwords do not match.'
    return
  }
  button.disabled = true
  button.textContent = 'Creating your local workspace…'
  feedback.textContent = ''
  try {
    const result = await window.freebuffDesktop.initialize(values)
    if (!result?.ok) throw new Error(result?.error || 'Setup could not finish.')
    feedback.textContent = 'Setup complete. Opening the dashboard…'
  } catch (error) {
    feedback.textContent = String(error?.message || error)
    button.disabled = false
    button.innerHTML = 'Try again <span aria-hidden="true">→</span>'
  }
})
