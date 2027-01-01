// The layers share a 200 × 180 coordinate system. Keep joints in the same
// space so the head, wheat stalk and waving arm can move independently.
export const mascot = `
<button class="grain-pal" type="button" aria-label="和小满打个招呼">
  <svg viewBox="0 0 200 180" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="pal-floor">
        <stop stop-color="currentColor" stop-opacity=".19"/>
        <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="pal-rice" cx=".42" cy=".35" r=".69">
        <stop stop-color="#fff"/>
        <stop offset=".67" stop-color="#fffcf4"/>
        <stop offset=".88" stop-color="#fff2d9"/>
        <stop offset="1" stop-color="#f6cf9e"/>
      </radialGradient>
      <linearGradient id="pal-grain" x1="0" y1="0" x2=".35" y2="1">
        <stop stop-color="#ffdd62"/><stop offset="1" stop-color="#f5ae22"/>
      </linearGradient>
      <radialGradient id="pal-cheek">
        <stop stop-color="#ff9069"/><stop offset=".76" stop-color="#ffa581"/>
        <stop offset="1" stop-color="#ffb590" stop-opacity=".58"/>
      </radialGradient>
    </defs>
    <ellipse class="pal-shadow" cx="100" cy="164" rx="64" ry="9" fill="url(#pal-floor)"/>
    <g class="pal-hop">
      <g stroke="#34271f" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round">
        <g fill="#fff1d6">
          <path d="M66 143C59 150 59 161 69 162Q81 164 84 148Z"/>
          <path d="M134 143C141 150 141 161 131 162Q119 164 116 148Z"/>
        </g>
        <g class="pal-breathe">
          <g class="pal-tilt">
            <g class="pal-wheat" stroke-width="5">
              <path d="M95 61Q90 38 116 27" fill="none"/>
              <path d="M97 49Q104 34 126 39Q118 57 97 49Z" fill="#98be59"/>
              <g fill="url(#pal-grain)">
                <path d="M94 41C83 35 86 24 101 17C109 28 105 40 94 41Z"/>
                <path d="M109 31C101 23 107 10 123 9C126 22 122 32 109 31Z"/>
                <path d="M126 27C120 16 133 6 147 10C147 23 137 31 126 27Z"/>
              </g>
              <path d="M93 31Q93 28 96 26M111 21Q112 18 115 17M131 17L135 15.5" stroke="#fff4b6" stroke-width="2.7" fill="none"/>
            </g>
            <path fill="#fff9ec" d="M54 110C43 109 26 121 32 131Q39 142 55 125Z"/>
            <path class="pal-arm" fill="#fff9ec" d="M146 110C157 109 174 121 168 131Q161 142 145 125Z"/>
            <path fill="url(#pal-rice)" stroke-width="6" d="M94 55C107 54 119 67 131 80C147 97 155 115 153 129C150 149 132 155 100 155C64 155 46 146 46 125C46 108 60 84 73 68C81 59 87 56 94 55Z"/>
            <g class="pal-face" stroke="none">
              <g fill="url(#pal-cheek)">
                <ellipse cx="65" cy="125" rx="10.5" ry="6.8"/>
                <ellipse cx="135" cy="125" rx="10.5" ry="6.8"/>
              </g>
              <g class="pal-eyes" fill="#30241e">
                <ellipse cx="78" cy="111" rx="5.65" ry="7.8"/>
                <ellipse cx="122" cy="111" rx="5.65" ry="7.8"/>
                <g fill="#fff">
                  <circle cx="76.5" cy="108" r="1.65"/><circle cx="120.5" cy="108" r="1.65"/>
                </g>
              </g>
              <path class="pal-smile" d="M92 119C94 127 106 127 108 119" fill="none" stroke="#34271f" stroke-width="5"/>
              <g class="pal-laugh" stroke="#34271f" stroke-width="4.7">
                <path d="M71 113Q77 102 84 113M116 113Q123 102 129 113" fill="none"/>
                <path d="M91 118Q100 120 109 118C108 136 92 136 91 118Z" fill="#f88164" stroke-width="4"/>
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
    <g class="pal-stars" fill="#ffbd2f">
      <path d="M38 66Q39 78 49 79Q39 80 38 92Q37 80 27 79Q37 78 38 66Z"/>
      <path d="M164 41Q165 55 177 56Q165 57 164 71Q163 57 151 56Q163 55 164 41Z"/>
      <circle cx="178" cy="74" r="3.5"/><circle cx="50" cy="60" r="3"/>
    </g>
  </svg>
</button>`

export function mountMascot(page,input){
  const pal=page.querySelector('.grain-pal')
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  // Keep the editor's selection, including an unfinished Chinese composition.
  pal.onmousedown=e=>e.preventDefault()
  let greeting
  pal.onclick=()=>{
    if(!page.classList.contains('ai-empty'))return
    if(document.activeElement!==input)input.focus({preventScroll:true})
    if(pal.classList.contains('pal-hello'))return
    pal.classList.add('pal-hello')
    clearTimeout(greeting)
    greeting=setTimeout(()=>pal.classList.remove('pal-hello'),reduced.matches?680:1150)
  }
  const face=pal.querySelector('.pal-face')
  function look(x,y){
    face.style.transform='translate('+x+'px,'+y+'px)'
  }
  pal.onpointermove=e=>{
    if(reduced.matches||e.pointerType==='touch')return
    const box=pal.getBoundingClientRect()
    look((e.clientX-box.left)/box.width*7-3.5,(e.clientY-box.top)/box.height*5-2.5)
  }
  pal.onpointerleave=()=>look(0,0)
}
