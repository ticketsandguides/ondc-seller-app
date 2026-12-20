/** money is added and compared in whole paise, and written as rupees with two decimals */
const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const toRupees = (paise) => (paise / 100).toFixed(2);

module.exports = { toPaise, toRupees };
