import React from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Droplet, IndianRupee, Zap } from 'lucide-react';

const WeeklySummary = ({ orders = [] }) => {
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const weeklyOrders = orders.filter(
        (order) =>
            new Date(order.createdAt) >= oneWeekAgo &&
            !['rejected', 'cancelled'].includes(order.status)
    );

    const totalOrders = weeklyOrders.length;
    let totalQuantity = 0;
    let moneySpent = 0;
    let evsCharged = 0;

    weeklyOrders.forEach((order) => {
        totalQuantity += order.quantity || 0;
        moneySpent += order.totalPrice || 0;
        if (order.fuelType === 'ev') {
            evsCharged++;
        }
    });

    const stats = [
        {
            title: 'Total Orders',
            value: totalOrders.toString(),
            unit: 'orders',
            icon: ShoppingBag,
            color: 'bg-blue-500'
        },
        {
            title: 'Total Quantity',
            value: totalQuantity.toString(),
            unit: weeklyOrders.some((o) => o.fuelType === 'ev') ? 'units (L / kw)' : 'liters',
            icon: Droplet,
            color: 'bg-green-500'
        },
        {
            title: 'Money Spent',
            value: `₹${moneySpent.toLocaleString()}`,
            unit: 'this week',
            icon: IndianRupee,
            color: 'bg-orange-500'
        },
        {
            title: 'EVs Charged',
            value: evsCharged.toString(),
            unit: 'vehicles',
            icon: Zap,
            color: 'bg-purple-500'
        }
    ];

    return (
        <div className="mb-12">
            <div className="flex items-center justify-between mb-6">
                <h2 className="text-2xl font-bold text-neutral-800">Weekly Summary</h2>
                <Link to="/dashboard/orders" className="text-sm text-primary font-medium hover:underline">
                    View Full Report
                </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {stats.map((stat, index) => (
                    <div key={index} className="bg-white p-6 rounded-2xl border border-neutral-100 shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex items-start justify-between">
                            <div>
                                <p className="text-sm font-medium text-neutral-500 mb-1">{stat.title}</p>
                                <h4 className="text-3xl font-bold text-neutral-900">{stat.value}</h4>
                                <span className="text-xs text-neutral-400">{stat.unit}</span>
                            </div>
                            <div className={`p-3 rounded-xl ${stat.color.replace('500', '100')} text-${stat.color.replace('bg-', '').replace('-500', '')}-600`}>
                                <stat.icon size={22} />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default WeeklySummary;
