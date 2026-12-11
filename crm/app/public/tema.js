// Aplica el tema guardado antes de pintar, para que no parpadee.
(function () {
  try {
    var t = localStorage.getItem('halyon-tema');
    var oscuro = t === 'oscuro' || (t === 'sistema' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (oscuro) document.documentElement.classList.add('dark');
    // La barra del celular, del color del tema elegido (mismos que src/lib/tema.ts)
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', oscuro ? '#0F0F11' : '#F8F6F1');
  } catch (e) {}
})();
