'use strict';

// Only fixed text and numeric codes may go to the phone. PDD messages can
// include the signed request, identifiers and search terms.
const numeric = value => /^-?\d{1,9}$/.test(String(value)) ? String(value) : '';

function failure(error, method) {
  const code = numeric(error.error_code), sub = numeric(error.sub_code);
  const detail = [error.sub_msg, error.error_msg, error.sub_code].join(' ');
  const client = /client[ _-]?id|app[ _-]?key|应用编号|应用ID|应用不存在/i.test(detail);
  const account = /多多客|多多进宝|推广者|推手/.test(detail);
  const unlinked = /(?:未|没|请先|需要先|无).{0,8}(?:关联|绑定)|(?:not |un)(?:bound|linked|bind)|no binding/i.test(detail);
  const message = (text, issue) => {
    const codes = [code && '平台错误码 ' + code, sub && sub !== code && '子码 ' + sub].filter(Boolean);
    return {ok: false, message: text + (codes.length ? '（' + codes.join('，') + '）' : ''),
      ...(issue ? {issue} : {})};
  };
  if (code === '20005' || /白名单|ip地址|ip address/i.test(detail))
    return message('请核对开放平台的来源 IP 限制');
  if (code === '70036' || /测试状态/.test(detail))
    return message('应用测试额度受限，请在开放平台核对上线状态与调用额度');
  if (/^7003[245]$/.test(code) || /风控|存在风险|禁止调用|封禁/.test(detail))
    return message('平台限制了当前应用或账号，请在开放平台查看限制原因');
  if (['70031','52101'].includes(code) || /限流|频繁|rate limit|流量|请求次数/i.test(detail))
    return message('接口请求受限，请稍后再试');
  if (['20031','30000'].includes(code) || /没有授权访问|权限|permission|forbidden|无权|无此接口/i.test(detail))
    return message('请在开放平台核对应用的 ' + method + ' 接口权限');
  if (code === '20004' || /signature|invalid sign\b|sign error|签名|secret/i.test(detail))
    return message('签名未通过，请在服务端检查应用编号和密钥是否配套');
  // A mention of client_id alone does not mean the ID is invalid. In particular,
  // account linking comes before the separate PID / member authorization step.
  if (code === '10016' || (client && /应用不存在|应用已下线|client[ _-]?id.{0,6}(?:不正确|错误|无效|不存在)|invalid client[ _-]?id/i.test(detail)))
    return message('请核对 Vercel 的 PDD_CLIENT_ID 是否与开放平台应用编号一致，并检查应用是否已上线', 'client');
  if (sub !== '60001' && (client || account) && unlinked && !/推广位|站长授权/.test(detail))
    return message('平台提示应用未绑定，请在多多进宝的「多多客 API」核对并绑定该应用的 client_id', 'account');
  if ((client && sub !== '60001' && !/推广位|站长授权/.test(detail)) || (code === '50001' && sub === '20001'))
    return message('请在多多进宝「多多客 API」核对应用绑定，再比对 Vercel 的 PDD_CLIENT_ID', 'account');
  if (/timestamp|时间戳|请求时间/i.test(detail))
    return message('请检查后台服务器时间');
  if (['20034','70033','52102','52103'].includes(code) || /维护|暂时不可用/.test(detail))
    return message('平台接口暂时不可用，请稍后再试');
  if (/媒体|media_id/i.test(detail))
    return message('请在多多进宝检查媒体审核状态和推广位所属媒体');
  if (/多多客账号|多多客账户|多多进宝账号|多多进宝账户|未入驻|未开通多多/.test(detail))
    return message('请在多多进宝核对推广者入驻状态和应用绑定', 'account');
  if (sub === '60001' || /备案|站长授权|未绑定已经?授权/.test(detail))
    return message('请在查价网页点「检测推广位」，核对推广位与用户备案', 'binding');
  if (/\bp_?id\b|推广位|custom_parameters|\buid\b/i.test(detail))
    return message('请在查价网页点「检测推广位」，核对推广位和用户参数', 'pid');
  if (/授权|token|oauth/i.test(detail))
    return message('平台要求授权，请核对多多客授权关系和接口类型');
  if (/商品|goods_sign|关键词|keyword/i.test(detail))
    return message('请改用商品名搜索，并核对该商品是否参与多多进宝');
  if (/page_size|每页|分页/i.test(detail))
    return message('平台拒绝了分页参数，请核对搜索接口的每页数量限制');
  if (/参数|parameter/i.test(detail) || ['10000','10001','21001','21002'].includes(code))
    return message('平台提示请求参数异常，请在开放平台核对 ' + method + ' 的调用记录', 'params');
  const time = new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  const label = code === '50001' ? '多多进宝业务服务错误' : '平台调用失败';
  return message(label + '，请查开放平台北京时间 ' + time + ' 的 ' + method + ' 记录', 'unknown');
}

module.exports = { failure };
