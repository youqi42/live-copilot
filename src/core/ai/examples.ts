// Labeled example comments (Spanish first, some English and Spanglish) for the on-device tagger.
// The tagger embeds these once and labels each chat comment by its nearest examples.
// Add real comments here when the tagger gets one wrong; that is the whole training loop.

import type { Mood } from '../insights/sentiment';
import type { Intent } from './types';

export const MOOD_EXAMPLES: Record<Mood, string[]> = {
  excited: [
    'ya agregué dos al carrito 🔥', 'ya lo tengo en el carrito', 'pedí 3!!', 'me llevo el combo', 'ese sí lo compro', 'a huevo ya compré', 'ya caí jaja', 'listo comprado', 'ya está pagado', 'yo quiero de todos', 'está buenísimo ese precio corran', 'ahorita lo compro', 'ya me lo llevé',
    'lo quiero ya', 'yo quiero uno', 'ya lo compré!!', 'ya compre 2', 'me lo llevo', 'necesito ese', 'ya quiero que me llegue',
    'wow que precio', 'uff está regalado', 'corran por el suyo', 'ya pedí el mío 🔥🔥', 'ando bien emocionada', 'apartame uno',
    'quiero dos de esos', 'lo necesito en mi vida', 'take my money', 'just ordered!!', 'omg i need this', 'ya está en mi carrito 🛒',
    'se me antojó', 'ese precio está buenísimo 😍', 'yo ya compré el mío', 'vamos por otro', 'no me lo pierdo',
  ],
  positive: [
    'me encantó el colágeno, me funcionó súper', 'buenas noches desde Arizona', 'qué linda eres', 'gracias amiga', 'Dios te bendiga', 'excelente servicio', 'me llegó todo bien', 'el mejor live', 'eres muy amable', 'qué buena explicación', 'a mi mamá le encantó', 'ya me siento mejor con las gomitas',
    'gracias por la información', 'me encanta tu live', 'te amo Daisy ❤️', 'muy buenos productos', 'yo lo uso y me funcionó',
    'excelente producto', 'saludos desde Texas', 'bendiciones', 'qué bonita', 'eres la mejor', 'me gusta mucho', 'lo recomiendo',
    'me llegó rápido, gracias', 'buenas noches a todos', 'hola hermosa', 'love it', 'great live', 'thank you!', 'buen día',
    'ya llevo un mes tomándolo y me siento mejor', 'qué buena vibra', 'feliz noche', '👏👏👏', '❤️❤️❤️',
  ],
  confused: [
    'cuál es cuál?', 'no sé cuál es el número', 'cómo le hago para comprar?', 'dónde lo encuentro?', 'qué número es el de fresa?', 'cuál es para el colon?', 'es diferente al de ayer?', 'no le entendí al cupón', 'sirve para la inflamación?', 'cuál me sirve para dormir?',
    'no entiendo cómo funciona', 'cuál es la diferencia?', 'cómo se toma?', 'cuál me recomiendas?', 'qué es eso?', 'para qué sirve?',
    'no entendí el precio', 'dónde está el link?', 'cuál número es?', 'es el mismo que el otro?', 'cómo aplico el cupón?',
    'cuántas cápsulas son?', 'cuál es mejor para bajar de peso?', 'se puede tomar con otras pastillas?', 'how does it work?',
    'which one is it?', 'what is that?', 'no le entiendo', 'y eso cómo se usa', 'explica otra vez porfa', 'cuál es el del gas?',
    'no sé cuál comprar', 'es para hombre o mujer?', '🤔🤔',
  ],
  frustrated: [
    'está carísimo', 'muy caro para lo que es', 'no se escucha', 'no hay audio', 'se congeló', 'mi orden sigue sin llegar', 'el pago no pasa', 'no me deja pagar', 'otra vez agotado', 'nadie me contesta', 'ya me cansé de esperar', 'me llegó roto', 'se trabó la app', 'no carga el carrito',
    'no me deja comprar', 'no me aparece el cupón', 'no se oye nada', 'se traba el live', 'ya se agotó otra vez', 'está muy caro',
    'nunca me llegó mi pedido', 'me cobraron dos veces', 'llevo semanas esperando', 'no funciona el link', 'quiero un reembolso',
    'siempre se acaba rápido', 'no contestan mis preguntas', 'ya pregunté tres veces', 'no sale el descuento', 'el código no sirve',
    'it doesn\'t work', 'still waiting for my order', 'too expensive', 'can\'t check out', 'me ignoras 😤', 'no me llega nada 🙄',
    'ya no hay?? 😡', 'otra vez sin stock',
  ],
  hostile: [
    'eso es mentira, no sirve', 'fraude no compren', 'ladrona', 'this is fake', 'son unas ratas', 'no sirve para nada, pura estafa', 'vendedora mentirosa', 'qué ridícula', 'no le compren nada', 'son unos rateros', 'idiota',
    'son unos estafadores', 'esto es una estafa', 'no compren, es fraude', 'mentirosa', 'basura de producto', 'ratas',
    'qué porquería', 'pura mentira', 'scam', 'fake products', 'liars', 'no le crean nada', 'eres una ridícula', 'cállate ya',
    'qué asco de live', 'ladrones', 'vendes puro veneno', 'denúncienla', '🖕', '🤡🤡', 'tu producto me hizo daño, estafadora',
  ],
  neutral: [
    'aquí desde el trabajo viéndote', 'holaaa', 'jajajaj', 'buenas buenas', 'qué onda', 'viendo desde el celular', 'hola a todos', 'ya llegué', 'aquí andamos', 'aquí reportándome', 'saludos', 'good evening',
    'hola', 'buenas', 'aquí viendo', 'presente', 'jajaja', 'ok', 'sí', 'no', 'desde California', 'primera vez aquí', 'llegué',
    'jaja que risa', 'aquí estoy', 'mmm', 'ya regresé', 'hello', 'hi', 'here', 'quién más está viendo?', 'acabo de entrar',
    'ya me uní', 'lol', '😂😂', 'yo', '1', 'a', 'x', 'buenas tardes',
  ],
};



export const INTENT_EXAMPLES: Record<Intent, string[]> = {
  product: [
    'el 7 es el de las gomitas?', 'cuál es mejor el 3 o el 5?', 'link?', 'el link', 'link porfa', 'cuál sirve para la inflamación?', 'tienes para el cabello?', 'el 9 es de fresa?', 'quiero el número 4', 'pásame el link del 3', 'el 12 qué es?', 'tienen de mango?', 'yo quiero el de fresa',
    'tienen el colágeno?', 'el 9 tiene azúcar?', 'cuántas cápsulas trae el bote?', 'ese viene en otro sabor?', 'el de fresa es para el colon?',
    'cuánto dura el bote?', 'quiero el de la piña', 'link del 5 porfa', 'pon el link del colágeno', 'es natural?', 'trae garantía?',
    'es apto para diabéticos?', 'ese sirve para hombres?', 'cuál es el ingrediente principal?', 'does it have sugar?', 'is it vegan?',
    'el número 3 es el mismo de ayer?', 'quiero el del detox', 'viene en paquete de dos?', 'cuánto contenido trae?',
  ],
  restock: [
    'cuándo lo vuelven a tener? ya no alcancé', 'ya no hay del 9??', 'no hay más?', 'se acabó muy rápido', 'ya no aparece', 'está agotado el 5',
    'ya se agotó', 'cuándo vuelve a haber?', 'se acabó el de fresa', 'van a reponer?', 'ya no hay?', 'sold out again',
    'when is it back in stock?', 'cuándo lo vuelven a subir?', 'no alcancé, se acabó', 'suban más', 'pongan más stock',
    'regresa el de mango?', 'me quedé sin uno', 'out of stock', 'aparece agotado', 'ya no sale disponible',
  ],
  price: [
    'está carísimo', 'muy caro', 'cuánto está el 4?', 'en cuánto lo dejas?', 'cuánto está?', 'qué precio tiene?', 'cuánto me sale con envío?', 'tiene descuento hoy?', 'está barato', 'ese precio está bien?',
    'cuánto cuesta?', 'precio?', 'cuánto sale el 9?', 'a cómo está?', 'hay descuento?', 'tiene oferta?', 'cuánto con el cupón?',
    'hay 2x1?', 'cuál es el código de descuento?', 'cuánto es en total?', 'how much?', 'price please', 'any discount?',
    'cuánto queda con el envío?', 'bájale al precio', 'está en promoción?', 'cuánto vale el paquete?', 'precio del colágeno',
  ],
  howto: [
    'cómo se toma el de la piña?', 'puedo tomarlo si tengo diabetes?', 'lo puedo tomar si tomo pastillas?', 'cuántas al día?', 'se toma de noche?', 'sirve si estoy lactando?', 'cuánto tiempo lo tomo?',
    'cómo se toma?', 'cuántas veces al día?', 'se toma en ayunas?', 'para qué sirve?', 'lo puedo tomar embarazada?', 'tiene efectos secundarios?',
    'se disuelve en agua?', 'cómo lo preparo?', 'antes o después de comer?', 'cuánto tiempo para ver resultados?', 'how do I take it?',
    'side effects?', 'se puede tomar con la presión alta?', 'lo pueden tomar niños?', 'cuántas gomitas me como?', 'se toma con café?',
  ],
  shipping: [
    'me cobraron y no llegó nada', 'mi orden sigue sin llegar', 'how much is shipping?', 'cuándo llega mi pedido?', 'ya enviaron mi orden?', 'llega a Florida?', 'mi pedido dice entregado y no llegó', 'envían a Puerto Rico?',
    'cuánto tarda en llegar?', 'envían a Puerto Rico?', 'el envío es gratis?', 'mi pedido no llega', 'cuándo envían?', 'hacen envíos a México?',
    'ya me llegó el mío', 'dónde va mi paquete?', 'tracking?', 'shipping to Canada?', 'how long is shipping?', 'llega antes del viernes?',
    'mandan a Texas?', 'cuánto cobran de envío?', 'no me ha llegado mi orden', 'mi paquete llegó abierto',
  ],
  checkout: [
    'el pago no pasa', 'no entiendo cómo aplicar el código', 'no me deja pagar', 'se queda cargando al pagar', 'me dice que no hay cupones', 'no me salen los cupones', 'no deja finalizar la compra', 'el carrito no carga',
    'no me deja comprar', 'no me aparece el cupón', 'el código no funciona', 'no puedo pagar', 'me sale error al pagar', 'no me sale el descuento',
    'el link no abre', 'no me deja agregar al carrito', 'me cobra precio completo', 'cómo uso el cupón?', 'dónde pongo el código?',
    'can\'t check out', 'coupon not working', 'payment failed', 'no me acepta la tarjeta', 'no aparece el botón de comprar',
  ],
  giveaway: [
    'participando 🙋‍♀️', 'yo participo', 'quiero participar', 'me toca a mí', 'para el sorteo', 'cuándo es la rifa?', 'quién ganó el sorteo?', 'yo quiero el regalito',
    'cuándo es el sorteo?', 'quién ganó?', 'yo quiero ganar', 'participo', 'el regalo para mí', 'cómo participo en el giveaway?',
    'ya gané?', 'cuándo dan el ganador?', 'giveaway!', 'quiero el regalo', 'a qué hora es la rifa?', 'yo nunca gano',
    'me apunto al sorteo', 'qué hay que hacer para ganar?',
  ],
  shoutout: [
    'salúdame soy de Dallas', 'saludos para mí', 'saluda a mi comadre', 'mándale saludos a mi tía', 'un saludo desde Chicago', 'di mi nombre porfa',
    'salúdame', 'un saludo para mi mamá', 'mándame un saludo', 'saludos a mi hija Karla', 'Daisy saluda a Juanita', 'dime hola',
    'shout out please', 'say hi to me', 'saluda a los de Houston', 'un saludito', 'salúdame porfa es mi cumpleaños', 'nómbrame',
  ],
  show: [
    'lo puedes mostrar de cerca?', 'enséñalo otra vez', 'muéstrame el de fresa', 'a ver cómo se ve', 'enseña el bote por atrás', 'se ve muy lejos, acércalo',
    'muéstralo', 'enséñalo de cerca', 'enseña la etiqueta', 'muestra los ingredientes', 'a ver el bote', 'show me', 'show it again',
    'ponlo en cámara', 'déjame ver el de fresa', 'enseña cómo queda', 'muéstranos el 9', 'acércalo a la cámara', 'voltéalo',
  ],
  none: [
    'ya agregué 3 al carrito 🔥', 'ya lo pedí, gracias Daisy', 'me encantó el colágeno', 'eso es mentira', 'fraude', 'no se escucha', 'se congeló', 'omg yes', 'this is fake', 'jajajaj', 'holaaa', 'gracias amiga', 'buenas noches desde Arizona', 'aquí desde el trabajo', 'ya me llegó y me encantó', 'que bonito color',
    'hola', 'buenas noches', 'jajaja', 'aquí viendo', 'me encanta', 'te amo', 'qué bonita', 'gracias', 'bendiciones', 'presente',
    'ya compré', 'lo quiero', 'wow', 'ok', 'sí', 'ya regresé', 'desde California', 'estafa', 'qué rico', 'eres la mejor', '❤️', '🔥🔥',
    'me gusta tu blusa', 'qué calor hace', 'mi esposo también lo toma', 'yo lo uso diario', 'lol', 'buenísimo',
  ],
};
