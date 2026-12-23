from urllib.request import build_opener,Request,HTTPRedirectHandler
from urllib.error import HTTPError
import sys
class NoRedirect(HTTPRedirectHandler):
 def redirect_request(self,*args): return None
client=build_opener(NoRedirect)
origin=open('/run/oms-preview/origin').read().strip()
base=origin if 'public' in sys.argv else 'http://127.0.0.1:3080'
for path,method,status in [('/','GET',303),('/login','GET',200),('/api/auth','GET',200),('/api/orders','GET',401),('/api/materials','GET',401),('/api/users','POST',403),('/api/auth','POST',400),('/api/health','GET',401),('/_oms/rest/v1/','GET',404),('/tableConvert.com_gv5fb6.json','GET',404)]:
 headers={'Host':origin[8:],'Origin':origin,'Accept':'text/html' if path in ['/','/login'] else 'application/json','Content-Type':'application/json'}
 try:r=client.open(Request(base+path,data=b'{}' if method=='POST' else None,headers=headers,method=method),timeout=15)
 except HTTPError as e:r=e
 body=r.read()
 print(method,path,r.code,len(body),flush=True)
 assert r.code==status, (path,status)
 if path=='/': assert r.headers.get('Location') in ['/login',origin+'/login']
 if path=='/login':
  assert b'PUBLIC_OMS_TEST_LISTENER' in body and b'toggle-section' not in body
  assert b'SUPABASE_SERVICE_ROLE_KEY' not in body
 if path=='/api/auth' and method=='GET':assert b'"user":null' in body
