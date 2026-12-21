// The gallery uses only local screenshots of the same demo session.
(() => {
  const section = document.querySelector('.studio')
  if (!section) return
  const get = selector => section.querySelector(selector)
  const presets = [...section.querySelectorAll('.preset')]
  const range = get('.divider')
  const after = get('.after img')
  const name = get('.after-label b')
  const modal = get('.studio-modal')
  const zoom = get('.studio-zoom')
  const scroll = get('.compare-scroll')
  const open = get('.compare-open')
  const wrap = get('.compare-wrap')
  function alignDivider() {
    const position = scroll.scrollLeft + scroll.clientWidth * range.valueAsNumber / 100
    scroll.style.setProperty('--cut',position + 'px')
  }
  scroll.onscroll = alignDivider
  new ResizeObserver(alignDivider).observe(scroll)
  const updateSplit = () => {
    get('.compare').style.setProperty('--split',range.value + '%')
    alignDivider()
    range.setAttribute('aria-valuetext',`${range.value}% ${get('.before-label').textContent}, ${100 - range.value}% ${name.textContent}`)
  }
  function updatePhotos() {
    const theme = document.documentElement.classList.contains('dark') ? 'night' : 'light'
    for (const img of section.querySelectorAll('img[data-night]')) {
      if (img.getAttribute('src') !== img.dataset[theme]) img.src = img.dataset[theme]
    }
  }
  new MutationObserver(updatePhotos).observe(document.documentElement,{attributes:true,attributeFilter:['class']})
  updatePhotos()
  range.oninput = updateSplit
  updateSplit()
  for (const button of presets) {
    button.onclick = () => {
      for (const item of presets) item.setAttribute('aria-pressed',String(item === button))
      Object.assign(after.dataset,button.querySelector('img').dataset)
      after.alt = name.textContent = button.querySelector('b').textContent
      updatePhotos()
      if (range.valueAsNumber > 70) range.value = '38'
      updateSplit()
    }
  }
  if (!modal.showModal) { open.hidden = true; return }
  function setZoom(on) {
    modal.classList.toggle('zoomed',on)
    zoom.setAttribute('aria-pressed',String(on))
    scroll.tabIndex = on ? 0 : -1
    scroll.scrollTo((scroll.scrollWidth - scroll.clientWidth)/2,(scroll.scrollHeight - scroll.clientHeight)/2)
    alignDivider()
  }
  zoom.onclick = () => setZoom(!modal.classList.contains('zoomed'))
  // Touch and trackpad use native scrolling, and a mouse can drag the image.
  let drag
  scroll.onpointerdown = event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !modal.classList.contains('zoomed')) return
    scroll.setPointerCapture(event.pointerId)
    drag = {x:event.clientX+scroll.scrollLeft,y:event.clientY+scroll.scrollTop}
  }
  scroll.onpointermove = event => {
    if (drag) scroll.scrollTo(drag.x-event.clientX,drag.y-event.clientY)
  }
  scroll.onlostpointercapture = () => { drag = null }
  open.onclick = () => {
    const slot = get('.compare-slot')
    slot.style.minHeight = slot.offsetHeight + 'px'
    open.hidden = true
    modal.append(wrap)
    modal.showModal()
    alignDivider()
    range.focus({preventScroll:true})
  }
  modal.onclose = () => {
    setZoom(false)
    const slot = get('.compare-slot')
    slot.append(wrap)
    slot.style.minHeight = ''
    alignDivider()
    open.hidden = false
    open.focus({preventScroll:true})
  }
  modal.onclick = event => { if (event.target === modal) modal.close() }
})()
