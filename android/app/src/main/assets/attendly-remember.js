(function(){
  if(window.__attendlyRememberLogin)return;
  window.__attendlyRememberLogin=true;
  var key='attendly.rememberedStudentId.v1', candidate=null;
  function get(){try{return localStorage.getItem(key)||'';}catch(e){return '';}}
  function put(id){try{if(id)localStorage.setItem(key,id);else localStorage.removeItem(key);}catch(e){}}
  function refresh(){
    var dashboard=document.querySelector('.at-app .at-sidebar');
    if(dashboard){if(candidate!==null){put(candidate);candidate=null;}return;}
    var form=document.querySelector('form.at-login-form');
    if(!form){candidate=null;return;}
    var id=form.querySelector('#at-student-id'), pass=form.querySelector('#at-password');
    if(!id||!pass||form.dataset.atRememberReady)return;
    // The newer hosted form implements remembering itself. Do not duplicate its logic.
    if(id.getAttribute('name')==='username'&&pass.getAttribute('autocomplete')==='current-password')return;
    form.dataset.atRememberReady='1';
    form.setAttribute('autocomplete','on');
    id.setAttribute('name','username');id.setAttribute('autocomplete','username');
    pass.setAttribute('name','password');pass.setAttribute('autocomplete','current-password');
    var saved=get();
    if(saved&&!id.value){
      var setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      setter.call(id,saved);id.dispatchEvent(new Event('input',{bubbles:true}));
      id.dispatchEvent(new Event('change',{bubbles:true}));
    }
    var label=document.createElement('label');label.className='at-consent';
    var check=document.createElement('input');check.type='checkbox';check.checked=!!saved;
    var copy=document.createElement('span');copy.textContent='Remember student ID on this device. Save the password in your Android password manager.';
    label.appendChild(check);label.appendChild(copy);
    var consent=form.querySelector('.at-consent');
    if(consent)form.insertBefore(label,consent);else form.appendChild(label);
    check.addEventListener('change',function(){if(!check.checked)put('');});
    form.addEventListener('submit',function(){candidate=check.checked?id.value.trim():'';},true);
    var forget=document.createElement('button');forget.type='button';forget.className='at-login-back';
    forget.textContent='Forget saved student ID';
    forget.addEventListener('click',function(){put('');candidate=null;check.checked=false;var setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(id,'');id.dispatchEvent(new Event('input',{bubbles:true}));id.dispatchEvent(new Event('change',{bubbles:true}));});
    form.appendChild(forget);
  }
  document.addEventListener('click',function(e){if(e.target.closest('.at-app button[title="Sign out"]')){candidate=null;put('');}},true);
  new MutationObserver(refresh).observe(document.documentElement,{childList:true,subtree:true});
  refresh();
})();