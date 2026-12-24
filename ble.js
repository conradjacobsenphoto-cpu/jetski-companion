// Bluetooth link to the speedo. Same interface for the web page (Web Bluetooth) and
// the phone app (window.NativeBle, provided by app/native.js).
const SVC='8f1a0001-5c2e-4b7a-9d0e-3a6b7c8d9e10',CMD='8f1a0002-5c2e-4b7a-9d0e-3a6b7c8d9e10',MAP='8f1a0003-5c2e-4b7a-9d0e-3a6b7c8d9e10',STAT='8f1a0004-5c2e-4b7a-9d0e-3a6b7c8d9e10';

class WebLink{
  constructor(){this.chars=null;this.dev=null;this.packet=500;
    this.onValue=e=>this.onText(new TextDecoder().decode(e.target.value))}   // one function, so reconnecting can't add it twice
  get connected(){return !!(this.chars&&this.dev&&this.dev.gatt.connected)}
  get name(){return this.dev?this.dev.name:''}
  async pick(){
    if(!navigator.bluetooth)throw new Error('This browser has no Web Bluetooth. Use the JetSki Speedo app, Chrome on Android/desktop, or Bluefy on iPhone.');
    this.dev=await navigator.bluetooth.requestDevice({filters:[{services:[SVC]}]});
    this.dev.addEventListener('gattserverdisconnected',()=>{this.chars=null;this.onDown()});
  }
  async open(){
    const s=await this.dev.gatt.connect(),svc=await s.getPrimaryService(SVC);
    const cmd=await svc.getCharacteristic(CMD),map=await svc.getCharacteristic(MAP),st=await svc.getCharacteristic(STAT);
    st.addEventListener('characteristicvaluechanged',this.onValue);   // not the on... property: Bluefy may ignore it
    await st.startNotifications();        // encrypted -> phone asks for the PIN on first pairing
    this.chars={cmd,map};
  }
  known(){return !!this.dev}
  async write(ch,bytes,ack=true){return ack?this.chars[ch].writeValueWithResponse(bytes):this.chars[ch].writeValueWithoutResponse(bytes)}
  async close(){if(this.dev)this.dev.gatt.disconnect()}
}

const link=window.NativeBle?new window.NativeBle({SVC,CMD,MAP,STAT}):new WebLink();
const isApp=!!window.NativeBle;
if(isApp)window.speedoForget=()=>link.forget();
